import { Router } from 'express';
import { pool } from '../db/pool.js';
import { cleanCurrency, nextChargeDate, withRenewal } from '../lib/billing.js';
import { daysBetween, today } from '../lib/dates.js';
import {
  createPaymentSchema,
  createSubscriptionSchema,
  idParam,
  listSubscriptionsQuery,
  parse,
  updateSubscriptionSchema,
  upcomingQuery,
} from '../lib/validate.js';

// JSON field names match the database columns (snake_case), e.g. "price_cents".
// Money is in cents: 15.49 -> 1549.
// Every subscription sent back also has two calculated fields:
//   next_renewal_date  the next charge date (null if paused / cancelled)
//   days_left          days from today until that date

export const subscriptionsRouter = Router();

// GET /subscriptions
//   ?user_id=1                only that user's subscriptions
//   ?status=active,trial      only these statuses
//   ?category=Music           only this category (not case-sensitive)
//   ?q=net                    search in name, category and plan
//   ?sort=created|name|price|next_renewal  &order=asc|desc
subscriptionsRouter.get('/', async (req, res) => {
  const query = parse(listSubscriptionsQuery, req.query);
  const where: string[] = [];
  const values: unknown[] = [];
  // Adds a condition; every "?" in it becomes the same $n parameter.
  const add = (sql: string, value: unknown) => {
    values.push(value);
    where.push(sql.replaceAll('?', `$${values.length}`));
  };
  if (query.user_id !== undefined) add('user_id = ?', query.user_id);
  if (query.status) add('status = ANY(?)', query.status);
  if (query.category) add('lower(category) = lower(?)', query.category);
  if (query.q) add('(name ILIKE ? OR category ILIKE ? OR plan ILIKE ?)', `%${query.q}%`);

  const orderBy = { created: 'created_at', name: 'lower(name)', price: 'price_cents', next_renewal: 'created_at' }[query.sort];
  const { rows } = await pool.query(
    `SELECT * FROM subscriptions ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY ${orderBy} ${query.order === 'desc' ? 'DESC' : 'ASC'}, id`,
    values,
  );
  let result = rows.map((row) => withRenewal(row));
  if (query.sort === 'next_renewal') {
    // Subscriptions that won't renew (null) always go last.
    const sign = query.order === 'desc' ? -1 : 1;
    result = result.sort((a, b) =>
      a.next_renewal_date === b.next_renewal_date ? 0
      : a.next_renewal_date === null ? 1
      : b.next_renewal_date === null ? -1
      : sign * a.next_renewal_date.localeCompare(b.next_renewal_date),
    );
  }
  res.json(result);
});

// GET /subscriptions/upcoming?user_id=1&days=7
// Charges due between today and `days` days from now, soonest first.
// "paid" is true if that charge was already marked as paid.
subscriptionsRouter.get('/upcoming', async (req, res) => {
  const { user_id, days } = parse(upcomingQuery, req.query);
  const date = today();
  const { rows } = await pool.query(
    `SELECT * FROM subscriptions WHERE status IN ('active', 'trial') ${user_id !== undefined ? 'AND user_id = $1' : ''}`,
    user_id !== undefined ? [user_id] : [],
  );
  const upcoming = rows
    .map((row) => ({ row, due: nextChargeDate(row, date)! }))
    .filter(({ due }) => daysBetween(date, due) <= days);

  const paid = new Set<string>();
  if (upcoming.length > 0) {
    const { rows: payments } = await pool.query<{ subscription_id: number; due_date: string }>(
      'SELECT subscription_id, due_date FROM payments WHERE subscription_id = ANY($1)',
      [upcoming.map((u) => u.row.id)],
    );
    for (const p of payments) paid.add(`${p.subscription_id}:${p.due_date}`);
  }

  res.json(
    upcoming
      .sort((a, b) => a.due.localeCompare(b.due) || a.row.name.localeCompare(b.row.name))
      .map(({ row, due }) => ({
        subscription_id: row.id,
        user_id: row.user_id,
        name: row.name,
        category: row.category,
        color: row.color,
        status: row.status,
        due_date: due,
        days_left: daysBetween(date, due),
        amount_cents: row.price_cents,
        currency: cleanCurrency(row.currency),
        paid: paid.has(`${row.id}:${due}`),
      })),
  );
});

// GET /subscriptions/:id -> one subscription
subscriptionsRouter.get('/:id', async (req, res) => {
  const result = await pool.query('SELECT * FROM subscriptions WHERE id = $1', [idParam(req)]);
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'Subscription not found' });
    return;
  }
  res.json(withRenewal(result.rows[0]));
});

// POST /subscriptions  body: { "user_id": 1, "name": "Netflix", "price_cents": 1549, ... }
subscriptionsRouter.post('/', async (req, res) => {
  const body = parse(createSubscriptionSchema, req.body);
  // Only insert the fields that were sent, so database defaults (like currency = 'USD') still apply.
  const columns = Object.keys(body).filter((key) => body[key as keyof typeof body] !== undefined);
  const values = columns.map((column) => body[column as keyof typeof body]);
  const placeholders = columns.map((_, index) => `$${index + 1}`);
  const result = await pool.query(
    `INSERT INTO subscriptions (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`,
    values,
  );
  res.status(201).json(withRenewal(result.rows[0]));
});

// PATCH /subscriptions/:id  body: only the fields to change, e.g. { "status": "paused" }
// If the price or currency changes, the old price is saved in the price history.
subscriptionsRouter.patch('/:id', async (req, res) => {
  const id = idParam(req);
  const body = parse(updateSubscriptionSchema, req.body);
  const fields = Object.keys(body).filter((key) => body[key as keyof typeof body] !== undefined);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // FOR UPDATE locks the row so two edits at the same time can't both record the same old price.
    const before = await client.query('SELECT price_cents, currency FROM subscriptions WHERE id = $1 FOR UPDATE', [id]);
    if (before.rowCount === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Subscription not found' });
      return;
    }
    const sets = fields.map((field, index) => `${field} = $${index + 1}`);
    const values: unknown[] = fields.map((field) => body[field as keyof typeof body]);
    values.push(id);
    const result = await client.query(
      `UPDATE subscriptions SET ${sets.join(', ')}, updated_at = now() WHERE id = $${values.length} RETURNING *`,
      values,
    );
    const old = before.rows[0];
    const updated = result.rows[0];
    if (old.price_cents !== updated.price_cents || cleanCurrency(old.currency) !== cleanCurrency(updated.currency)) {
      await client.query(
        `INSERT INTO price_changes (subscription_id, old_price_cents, new_price_cents, old_currency, new_currency)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, old.price_cents, updated.price_cents, old.currency, updated.currency],
      );
    }
    await client.query('COMMIT');
    res.json(withRenewal(updated));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

// DELETE /subscriptions/:id -> removes it (and its payments and price history)
subscriptionsRouter.delete('/:id', async (req, res) => {
  const result = await pool.query('DELETE FROM subscriptions WHERE id = $1 RETURNING *', [idParam(req)]);
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'Subscription not found' });
    return;
  }
  res.json({ deleted: result.rows[0] });
});

// GET /subscriptions/:id/price-history -> every price change, newest first
subscriptionsRouter.get('/:id/price-history', async (req, res) => {
  const id = idParam(req);
  const sub = await pool.query('SELECT id, name, price_cents, currency, created_at FROM subscriptions WHERE id = $1', [id]);
  if (sub.rowCount === 0) {
    res.status(404).json({ error: 'Subscription not found' });
    return;
  }
  const { rows } = await pool.query(
    'SELECT * FROM price_changes WHERE subscription_id = $1 ORDER BY changed_at DESC, id DESC',
    [id],
  );
  res.json({
    subscription_id: id,
    name: sub.rows[0].name,
    current_price_cents: sub.rows[0].price_cents,
    currency: cleanCurrency(sub.rows[0].currency),
    changes: rows.map((c) => ({
      id: c.id,
      old_price_cents: c.old_price_cents,
      new_price_cents: c.new_price_cents,
      old_currency: cleanCurrency(c.old_currency),
      new_currency: cleanCurrency(c.new_currency),
      // Only meaningful when the currency stayed the same.
      change_percent:
        c.old_currency === c.new_currency && c.old_price_cents > 0
          ? Math.round(((c.new_price_cents - c.old_price_cents) / c.old_price_cents) * 1000) / 10
          : null,
      changed_at: c.changed_at,
    })),
  });
});

// POST /subscriptions/:id/payments -> mark a charge as paid
// body (all optional): { "due_date": "2026-12-12", "amount_cents": 1799, "currency": "USD" }
// Without due_date, the next charge date is used; without amount, the current price.
subscriptionsRouter.post('/:id/payments', async (req, res) => {
  const id = idParam(req);
  const body = parse(createPaymentSchema, req.body);
  const sub = await pool.query('SELECT * FROM subscriptions WHERE id = $1', [id]);
  if (sub.rowCount === 0) {
    res.status(404).json({ error: 'Subscription not found' });
    return;
  }
  const row = sub.rows[0];
  const dueDate = body.due_date ?? nextChargeDate(row);
  if (!dueDate) {
    res.status(400).json({ error: `This subscription is ${row.status}; send a due_date to record a payment anyway` });
    return;
  }
  try {
    const result = await pool.query(
      `INSERT INTO payments (subscription_id, due_date, amount_cents, currency)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [id, dueDate, body.amount_cents ?? row.price_cents, body.currency ?? cleanCurrency(row.currency)],
    );
    res.status(201).json({ ...result.rows[0], currency: cleanCurrency(result.rows[0].currency) });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      res.status(409).json({ error: `The ${dueDate} charge is already marked as paid` });
      return;
    }
    throw error;
  }
});

// GET /subscriptions/:id/payments -> payment history, newest first
subscriptionsRouter.get('/:id/payments', async (req, res) => {
  const id = idParam(req);
  const sub = await pool.query('SELECT 1 FROM subscriptions WHERE id = $1', [id]);
  if (sub.rowCount === 0) {
    res.status(404).json({ error: 'Subscription not found' });
    return;
  }
  const { rows } = await pool.query('SELECT * FROM payments WHERE subscription_id = $1 ORDER BY due_date DESC', [id]);
  res.json(rows.map((p) => ({ ...p, currency: cleanCurrency(p.currency) })));
});
