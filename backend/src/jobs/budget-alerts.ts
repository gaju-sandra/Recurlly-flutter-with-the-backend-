import { pool } from '../db/pool.js';
import { startOfMonth, today } from '../lib/dates.js';
import { money, renderEmail } from '../lib/email-template.js';
import { sendEmail } from '../lib/mailer.js';
import { buildSummary } from '../lib/summary.js';

// Emails a user when their monthly spending (in their home currency) goes over their monthly budget.
// At most one email per user per month (budget_alerts_sent). Users without a budget,
// or with "reminder_emails": false, are skipped.

export interface BudgetAlertResult {
  date: string;
  checked: number;
  sent: { user_id: number; to: string; spent_cents: number; limit_cents: number }[];
  failed: { user_id: number; error: string }[];
}

export async function runBudgetAlerts(date: string = today()): Promise<BudgetAlertResult> {
  const result: BudgetAlertResult = { date, checked: 0, sent: [], failed: [] };
  const month = startOfMonth(date);

  // Only users who set a budget and still want emails.
  const { rows: users } = await pool.query<{ id: number; email: string; name: string | null }>(`
    SELECT u.id, u.email, u.name
    FROM users u
    JOIN user_settings b ON b.user_id = u.id AND b.key = 'monthly_budget_cents' AND b.value <> 'null'
    WHERE NOT EXISTS (
      SELECT 1 FROM user_settings e WHERE e.user_id = u.id AND e.key = 'reminder_emails' AND e.value = 'false'
    )
  `);

  for (const user of users) {
    result.checked += 1;
    const summary = await buildSummary(user.id, date);
    if (!summary.budget?.over_budget) continue;

    const claim = await pool.query(
      'INSERT INTO budget_alerts_sent (user_id, month) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING user_id',
      [user.id, month],
    );
    if (claim.rowCount === 0) continue;

    const { spent_cents, limit_cents, currency } = summary.budget;
    const over = money(spent_cents - limit_cents, currency);
    try {
      await sendEmail(
        renderEmail(user.email, {
          subject: `You're ${over} over your monthly budget`,
          hello: user.name ? `Hi ${user.name},` : 'Hi,',
          line: `Your subscriptions now cost ${money(spent_cents, currency)} a month, above your budget of ${money(limit_cents, currency)}.`,
          box: { label: 'Monthly spend', value: money(spent_cents, currency), caption: `Budget: ${money(limit_cents, currency)}` },
          advice: 'Open Recurrly to see which subscriptions you could pause or cancel.',
        }),
      );
      result.sent.push({ user_id: user.id, to: user.email, spent_cents, limit_cents });
    } catch (error) {
      await pool.query('DELETE FROM budget_alerts_sent WHERE user_id = $1 AND month = $2', [user.id, month]);
      result.failed.push({ user_id: user.id, error: (error as Error).message });
    }
  }
  return result;
}
