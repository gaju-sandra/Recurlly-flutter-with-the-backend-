import { pool } from '../db/pool.js';
import { cleanCurrency, monthlyCents, nextChargeDate, type BillableRow } from './billing.js';
import { daysBetween, today } from './dates.js';
import { getSettings } from './settings.js';

// Builds the numbers behind the Home "Monthly spend" card and the Insights screen.
// Only ACTIVE subscriptions count as spending (trials aren't charged yet; paused/cancelled aren't charged).
// Weekly, quarterly and yearly prices are turned into a monthly average so everything adds up.
// Money in different currencies is never added together: there is one total per currency,
// with the user's home currency first.

const round = (n: number) => Math.round(n);
const percent = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((part / whole) * 1000) / 10);

export async function buildSummary(userId: number, date = today()) {
  const settings = await getSettings(userId);
  const { rows } = await pool.query<BillableRow>(
    `SELECT id, name, price_cents, currency, frequency, status, start_date, trial_ends_at, category
     FROM subscriptions WHERE user_id = $1`,
    [userId],
  );

  const counts = { active: 0, trial: 0, paused: 0, cancelled: 0, total: rows.length };
  for (const row of rows) counts[row.status as keyof typeof counts] += 1;

  // Totals per currency.
  const byCurrency = new Map<string, { monthly: number; count: number; categories: Map<string, number> }>();
  for (const row of rows.filter((r) => r.status === 'active')) {
    const currency = cleanCurrency(row.currency);
    const entry = byCurrency.get(currency) ?? { monthly: 0, count: 0, categories: new Map() };
    const monthly = monthlyCents(row);
    const category = row.category?.trim() || 'Uncategorized';
    entry.monthly += monthly;
    entry.count += 1;
    entry.categories.set(category, (entry.categories.get(category) ?? 0) + monthly);
    byCurrency.set(currency, entry);
  }
  const totals = [...byCurrency.entries()]
    .sort(([a], [b]) => (a === settings.home_currency ? -1 : b === settings.home_currency ? 1 : a.localeCompare(b)))
    .map(([currency, entry]) => ({
      currency,
      active_count: entry.count,
      monthly_cents: round(entry.monthly),
      yearly_cents: round(entry.monthly * 12),
      by_category: [...entry.categories.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([category, monthly]) => ({
          category,
          monthly_cents: round(monthly),
          share_percent: percent(monthly, entry.monthly),
        })),
    }));

  // The soonest upcoming charge (active or trial).
  let nextPayment = null as null | {
    subscription_id: number;
    name: string;
    date: string;
    days_left: number;
    amount_cents: number;
    currency: string;
  };
  for (const row of rows) {
    const next = nextChargeDate(row, date);
    if (next && (!nextPayment || next < nextPayment.date)) {
      nextPayment = {
        subscription_id: row.id,
        name: row.name,
        date: next,
        days_left: daysBetween(date, next),
        amount_cents: row.price_cents,
        currency: cleanCurrency(row.currency),
      };
    }
  }

  // Budget, in the home currency.
  const homeMonthly = round(byCurrency.get(settings.home_currency)?.monthly ?? 0);
  const budget =
    settings.monthly_budget_cents === null
      ? null
      : {
          currency: settings.home_currency,
          limit_cents: settings.monthly_budget_cents,
          spent_cents: homeMonthly,
          remaining_cents: settings.monthly_budget_cents - homeMonthly,
          used_percent: percent(homeMonthly, settings.monthly_budget_cents),
          over_budget: homeMonthly > settings.monthly_budget_cents,
        };

  return { user_id: userId, date, home_currency: settings.home_currency, counts, totals, next_payment: nextPayment, budget };
}
