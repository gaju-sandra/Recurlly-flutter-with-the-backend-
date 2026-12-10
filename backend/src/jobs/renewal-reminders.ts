import { pool } from '../db/pool.js';
import { addDays, nextRenewalDate, today, type Frequency } from '../lib/dates.js';
import { inDays, longDate, money, renderEmail } from '../lib/email-template.js';
import { sendEmail } from '../lib/mailer.js';
import { getSettingsForUsers } from '../lib/settings.js';

// Emails each user some days before (their "reminder_days_before" setting, default 2):
//   * an active subscription renews       ("Netflix renews in 2 days: $17.99")
//   * a free trial ends                   ("Your Figma trial ends in 2 days")
// Users with "reminder_emails": false get nothing.
// Safe to run as often as you like: reminders_sent makes sure each email goes out only once.

export interface Row {
  id: number;
  user_id: number;
  name: string;
  price_cents: number;
  currency: string;
  frequency: Frequency;
  status: 'active' | 'trial';
  start_date: string;
  trial_ends_at: string | null;
  email: string;
  user_name: string | null;
}

export interface ReminderResult {
  date: string;
  checked: number;
  sent: { subscription_id: number; name: string; kind: string; due_date: string; to: string }[];
  failed: { subscription_id: number; error: string }[];
}

export function buildEmail(row: Row, kind: 'renewal' | 'trial_end', dueOn: string, daysBefore: number) {
  const price = money(row.price_cents, row.currency);
  const when = inDays(daysBefore);
  return renderEmail(row.email, {
    subject: kind === 'renewal' ? `${row.name} renews ${when}: ${price}` : `Your ${row.name} free trial ends ${when}`,
    hello: row.user_name ? `Hi ${row.user_name},` : 'Hi,',
    line:
      kind === 'renewal'
        ? `${row.name} will charge you ${price} on ${longDate(dueOn)}.`
        : `Your free trial of ${row.name} ends on ${longDate(dueOn)}. After that you'll be charged ${price} (${row.frequency}).`,
    box: { label: kind === 'renewal' ? 'Amount due' : 'Price after trial', value: price, caption: longDate(dueOn) },
    advice:
      kind === 'renewal'
        ? 'Still using it? Nothing to do. If not, cancel it before the charge.'
        : "If you don't want to keep it, cancel before the trial ends.",
  });
}

/** Sends every reminder that is due. `date` lets you pretend today is another day (for testing). */
export async function runRenewalReminders(date: string = today()): Promise<ReminderResult> {
  const result: ReminderResult = { date, checked: 0, sent: [], failed: [] };

  const { rows } = await pool.query<Row>(`
    SELECT s.id, s.user_id, s.name, s.price_cents, s.currency, s.frequency, s.status, s.start_date, s.trial_ends_at,
           u.email, u.name AS user_name
    FROM subscriptions s
    JOIN users u ON u.id = s.user_id
    WHERE s.status IN ('active', 'trial')
  `);
  const settings = await getSettingsForUsers([...new Set(rows.map((r) => r.user_id))]);

  for (const row of rows) {
    result.checked += 1;
    const userSettings = settings.get(row.user_id)!;
    if (!userSettings.reminder_emails) continue;
    const daysBefore = userSettings.reminder_days_before;
    const dueOn = addDays(date, daysBefore);

    let kind: 'renewal' | 'trial_end' | null = null;
    if (row.status === 'active' && nextRenewalDate(row.start_date, row.frequency, date) === dueOn) kind = 'renewal';
    if (row.status === 'trial' && row.trial_ends_at === dueOn) kind = 'trial_end';
    if (!kind) continue;

    // Claim the reminder first. If another run already claimed it, the INSERT does nothing and we skip.
    const claim = await pool.query(
      `INSERT INTO reminders_sent (subscription_id, kind, due_date) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING RETURNING subscription_id`,
      [row.id, kind, dueOn],
    );
    if (claim.rowCount === 0) continue;

    try {
      await sendEmail(buildEmail(row, kind, dueOn, daysBefore));
      result.sent.push({ subscription_id: row.id, name: row.name, kind, due_date: dueOn, to: row.email });
    } catch (error) {
      // Release the claim so the next run tries again.
      await pool.query('DELETE FROM reminders_sent WHERE subscription_id = $1 AND kind = $2 AND due_date = $3', [
        row.id,
        kind,
        dueOn,
      ]);
      result.failed.push({ subscription_id: row.id, error: (error as Error).message });
    }
  }
  return result;
}
