import { Router } from 'express';
import { pool } from '../db/pool.js';
import { nextRenewalDate, type Frequency } from '../lib/dates.js';

// JSON field names match the database columns (snake_case), e.g. "price_cents".
// Money is in cents: 15.49 -> 1549.

// Fields a client may set. id, user_id, created_at and updated_at are managed by the server.
const EDITABLE_FIELDS = [
  'name',
  'price_cents',
  'currency',
  'frequency',
  'status',
  'category',
  'plan',
  'payment_method',
  'color',
  'start_date',
  'trial_ends_at',
  'notes',
] as const;

const REQUIRED_FIELDS = ['name', 'price_cents', 'frequency', 'status', 'start_date'] as const;

// Adds "next_renewal_date" (calculated, not stored) to every subscription we send back.
// It's null for paused or cancelled subscriptions, which won't renew.
// For a trial, the first charge happens when the trial ends, so billing counts from trial_ends_at.
function withRenewal<T extends { start_date: string; frequency: Frequency; status: string; trial_ends_at: string | null }>(
  row: T,
) {
  let next: string | null = null;
  if (row.status === 'active') next = nextRenewalDate(row.start_date, row.frequency);
  if (row.status === 'trial') next = nextRenewalDate(row.trial_ends_at ?? row.start_date, row.frequency);
  return { ...row, next_renewal_date: next };
}

export const subscriptionsRouter = Router();

// GET /subscriptions               -> every subscription
// GET /subscriptions?user_id=<id>  -> only that user's subscriptions
subscriptionsRouter.get('/', async (req, res) => {
  const userId = req.query.user_id;
  const result =
    typeof userId === 'string'
      ? await pool.query('SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY created_at', [userId])
      : await pool.query('SELECT * FROM subscriptions ORDER BY created_at');
  res.json(result.rows.map(withRenewal));
});

// GET /subscriptions/:id -> one subscription
subscriptionsRouter.get('/:id', async (req, res) => {
  const result = await pool.query('SELECT * FROM subscriptions WHERE id = $1', [req.params.id]);
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'Subscription not found' });
    return;
  }
  res.json(withRenewal(result.rows[0]));
});

// POST /subscriptions  body: { "user_id": "...", "name": "Netflix", "price_cents": 1549, ... }
subscriptionsRouter.post('/', async (req, res) => {
  const body = req.body ?? {};
  const missing = ['user_id', ...REQUIRED_FIELDS].filter((field) => body[field] === undefined || body[field] === '');
  if (missing.length > 0) {
    res.status(400).json({ error: `Missing required field(s): ${missing.join(', ')}` });
    return;
  }

  // Only insert the fields that were sent, so database defaults (like currency = 'USD') still apply.
  const columns = ['user_id', ...EDITABLE_FIELDS.filter((field) => body[field] !== undefined)];
  const values = columns.map((column) => body[column]);
  const placeholders = columns.map((_, index) => `$${index + 1}`);

  const result = await pool.query(
    `INSERT INTO subscriptions (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`,
    values,
  );
  res.status(201).json(withRenewal(result.rows[0]));
});

// PATCH /subscriptions/:id  body: only the fields to change, e.g. { "status": "paused" }
subscriptionsRouter.patch('/:id', async (req, res) => {
  const body = req.body ?? {};
  const fields = EDITABLE_FIELDS.filter((field) => body[field] !== undefined);
  if (fields.length === 0) {
    res.status(400).json({ error: `Send at least one of: ${EDITABLE_FIELDS.join(', ')}` });
    return;
  }

  const sets = fields.map((field, index) => `${field} = $${index + 1}`);
  const values: unknown[] = fields.map((field) => body[field]);
  values.push(req.params.id);

  const result = await pool.query(
    `UPDATE subscriptions SET ${sets.join(', ')}, updated_at = now() WHERE id = $${values.length} RETURNING *`,
    values,
  );
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'Subscription not found' });
    return;
  }
  res.json(withRenewal(result.rows[0]));
});

// DELETE /subscriptions/:id -> removes it (and its payments, via ON DELETE CASCADE)
subscriptionsRouter.delete('/:id', async (req, res) => {
  const result = await pool.query('DELETE FROM subscriptions WHERE id = $1 RETURNING *', [req.params.id]);
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'Subscription not found' });
    return;
  }
  // Send back what was deleted, so you can see it in Postman.
  res.json({ deleted: result.rows[0] });
});
