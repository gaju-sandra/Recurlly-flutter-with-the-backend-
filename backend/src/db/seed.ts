import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { addDays, today } from '../lib/dates.js';
import { pool } from './pool.js';

// `npm run db:seed`: creates (or re-creates) a demo user with realistic subscriptions,
// payments, a price change and a budget, all relative to today, so every screen and route
// has something to show. Only the demo user is touched; your other data is left alone.

const DEMO_EMAIL = 'demo@recurrly.app';
const DEMO_PASSWORD = 'demo1234';

const scryptAsync = promisify(scrypt) as (password: string, salt: string, keylen: number) => Promise<Buffer>;
async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await scryptAsync(password, salt, 64)).toString('hex')}`;
}

// Same date, n months earlier (Jan 31 -> Dec 31, Mar 31 -> Feb 28).
function monthsBefore(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1 - n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 - n, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

const t = today();
type Sub = {
  name: string; price_cents: number; frequency: string; status: string; category: string; color: string;
  start_date: string; trial_ends_at?: string; plan?: string; payment_method?: string; notes?: string;
};
// Start dates are picked so renewals fall at known days from today.
const subscriptions: Sub[] = [
  { name: 'Spotify', price_cents: 999, frequency: 'monthly', status: 'active', category: 'Music', color: '#1db954', start_date: monthsBefore(addDays(t, 2), 3), plan: 'Premium Individual', payment_method: 'Visa ending 8530' },
  { name: 'Netflix', price_cents: 1799, frequency: 'monthly', status: 'active', category: 'Entertainment', color: '#e50914', start_date: monthsBefore(addDays(t, 5), 8), plan: 'Standard', payment_method: 'Visa ending 8530' },
  { name: 'Gym membership', price_cents: 1500, frequency: 'weekly', status: 'active', category: 'Fitness', color: '#fc4c02', start_date: addDays(t, -10), payment_method: 'Mobile money' },
  { name: 'ChatGPT Plus', price_cents: 2000, frequency: 'monthly', status: 'active', category: 'AI Tools', color: '#10a37f', start_date: monthsBefore(addDays(t, 12), 2), payment_method: 'Mastercard ending 2408' },
  { name: 'iCloud+', price_cents: 299, frequency: 'monthly', status: 'active', category: 'Cloud Storage', color: '#3693f3', start_date: monthsBefore(addDays(t, 20), 14), plan: '200 GB' },
  { name: 'Duolingo Super', price_cents: 8399, frequency: 'yearly', status: 'active', category: 'Education', color: '#58cc02', start_date: monthsBefore(addDays(t, 60), 12) },
  { name: 'Figma', price_cents: 1500, frequency: 'monthly', status: 'trial', category: 'Design', color: '#a259ff', start_date: addDays(t, -12), trial_ends_at: addDays(t, 2), plan: 'Professional', notes: 'Decide before the trial ends' },
  { name: 'Strava', price_cents: 1199, frequency: 'monthly', status: 'paused', category: 'Fitness', color: '#fc4c02', start_date: monthsBefore(t, 5) },
  { name: 'Canva Pro', price_cents: 11999, frequency: 'yearly', status: 'cancelled', category: 'Design', color: '#00c4cc', start_date: monthsBefore(t, 18) },
];

const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query('DELETE FROM users WHERE email = $1', [DEMO_EMAIL]); // cascades to everything of theirs
  const { rows: [user] } = await client.query(
    'INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING id',
    [DEMO_EMAIL, await hashPassword(DEMO_PASSWORD), 'Demo'],
  );

  const ids: Record<string, number> = {};
  for (const s of subscriptions) {
    const { rows: [row] } = await client.query(
      `INSERT INTO subscriptions (user_id, name, price_cents, frequency, status, category, color, start_date,
                                  trial_ends_at, plan, payment_method, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [user.id, s.name, s.price_cents, s.frequency, s.status, s.category, s.color, s.start_date,
       s.trial_ends_at ?? null, s.plan ?? null, s.payment_method ?? null, s.notes ?? null],
    );
    ids[s.name] = row.id;
  }

  // Netflix went up from $15.49 to $17.99 three months ago.
  await client.query(
    `INSERT INTO price_changes (subscription_id, old_price_cents, new_price_cents, old_currency, new_currency, changed_at)
     VALUES ($1, 1549, 1799, 'USD', 'USD', now() - interval '3 months')`,
    [ids['Netflix']],
  );

  // Last month's Netflix, Spotify and ChatGPT charges were paid.
  for (const [name, days, amount] of [['Spotify', 2, 999], ['Netflix', 5, 1799], ['ChatGPT Plus', 12, 2000]] as const) {
    await client.query(
      `INSERT INTO payments (subscription_id, due_date, amount_cents, currency, paid_at)
       VALUES ($1, $2, $3, 'USD', $2::date + interval '9 hours')`,
      [ids[name], monthsBefore(addDays(t, days), 1), amount],
    );
  }

  // A $120 budget: the demo user is slightly over it, so the budget alert has something to say.
  await client.query(
    `INSERT INTO user_settings (user_id, key, value) VALUES ($1, 'monthly_budget_cents', '12000'), ($1, 'reminder_days_before', '2')`,
    [user.id],
  );

  await client.query('COMMIT');
  console.log(`Demo data ready for user id ${user.id} (${DEMO_EMAIL}, password ${DEMO_PASSWORD}):`);
  console.log(`  ${subscriptions.length} subscriptions, 3 payments, 1 price change, $120 monthly budget`);
  console.log(`  Try: GET http://localhost:4000/users/${user.id}/summary`);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await pool.end();
}
