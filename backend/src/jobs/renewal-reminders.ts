import { pool } from '../db/pool.js';
import { addDays, nextRenewalDate, today, type Frequency } from '../lib/dates.js';
import { sendEmail } from '../lib/mailer.js';

// Emails each user REMINDER_DAYS_BEFORE days (default 2) before:
//   * an active subscription renews       ("Netflix renews in 2 days: $17.99")
//   * a free trial ends                   ("Your Figma trial ends in 2 days")
// Safe to run as often as you like: reminders_sent makes sure each email goes out only once.

const DAYS_BEFORE = Number(process.env.REMINDER_DAYS_BEFORE ?? 2);

export interface Row {
  id: number;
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
  dueOn: string;
  checked: number;
  sent: { subscription_id: number; name: string; kind: string; to: string }[];
  failed: { subscription_id: number; error: string }[];
}

const money = (cents: number, currency: string) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);

const longDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

// Subscription names are typed by users, so escape them before putting them in HTML.
const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function buildEmail(row: Row, kind: 'renewal' | 'trial_end', dueOn: string) {
  const price = money(row.price_cents, row.currency.trim());
  const when = DAYS_BEFORE === 1 ? 'tomorrow' : `in ${DAYS_BEFORE} days`;
  const hello = row.user_name ? `Hi ${row.user_name},` : 'Hi,';
  const subject =
    kind === 'renewal' ? `${row.name} renews ${when}: ${price}` : `Your ${row.name} free trial ends ${when}`;
  const line =
    kind === 'renewal'
      ? `${row.name} will charge you ${price} on ${longDate(dueOn)}.`
      : `Your free trial of ${row.name} ends on ${longDate(dueOn)}. After that you'll be charged ${price} (${row.frequency}).`;
  const advice =
    kind === 'renewal'
      ? 'Still using it? Nothing to do. If not, cancel it before the charge.'
      : "If you don't want to keep it, cancel before the trial ends.";

  const text = `${hello}\n\n${line}\n${advice}\n\n- Recurrly`;
  const html = `
  <div style="font-family:Arial,sans-serif;background:#fff9e3;padding:24px;color:#081126">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:24px">
      <p style="margin:0 0 4px;font-size:13px;color:#ea7a53;font-weight:bold;letter-spacing:1px">RECURRLY</p>
      <h2 style="margin:0 0 16px;font-size:20px">${escapeHtml(subject)}</h2>
      <p style="margin:0 0 12px">${escapeHtml(hello)}</p>
      <p style="margin:0 0 12px">${escapeHtml(line)}</p>
      <div style="background:#ea7a53;color:#ffffff;border-radius:12px;padding:16px;margin:16px 0">
        <div style="font-size:13px">${kind === 'renewal' ? 'Amount due' : 'Price after trial'}</div>
        <div style="font-size:26px;font-weight:bold">${escapeHtml(price)}</div>
        <div style="font-size:13px">${escapeHtml(longDate(dueOn))}</div>
      </div>
      <p style="margin:0;color:#555">${escapeHtml(advice)}</p>
    </div>
  </div>`;
  return { to: row.email, subject, text, html };
}

/** Sends every reminder that is due. `date` lets you pretend today is another day (for testing). */
export async function runRenewalReminders(date: string = today()): Promise<ReminderResult> {
  const dueOn = addDays(date, DAYS_BEFORE);
  const result: ReminderResult = { date, dueOn, checked: 0, sent: [], failed: [] };

  const { rows } = await pool.query<Row>(`
    SELECT s.id, s.name, s.price_cents, s.currency, s.frequency, s.status, s.start_date, s.trial_ends_at,
           u.email, u.name AS user_name
    FROM subscriptions s
    JOIN users u ON u.id = s.user_id
    WHERE s.status IN ('active', 'trial')
  `);

  for (const row of rows) {
    result.checked += 1;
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
      await sendEmail(buildEmail(row, kind, dueOn));
      result.sent.push({ subscription_id: row.id, name: row.name, kind, to: row.email });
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

/** Runs the reminders now, then once every hour while the server is up. */
export function scheduleRenewalReminders(): void {
  const run = () =>
    runRenewalReminders()
      .then((r) => r.sent.length + r.failed.length > 0 && console.log('[reminders]', JSON.stringify(r)))
      .catch((error) => console.error('[reminders] run failed:', error));
  run();
  setInterval(run, 60 * 60 * 1000);
}
