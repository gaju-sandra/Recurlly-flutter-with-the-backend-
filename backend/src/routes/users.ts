import { Router } from 'express';
import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { pool } from '../db/pool.js';
import { getSettings, saveSettings } from '../lib/settings.js';
import { buildSummary } from '../lib/summary.js';
import { createUserSchema, idParam, parse, updateSettingsSchema, updateUserSchema } from '../lib/validate.js';

// Users exist so subscriptions have an owner. There is no login yet:
// for now you create a user here and pass its id when creating subscriptions.

const scryptAsync = promisify(scrypt) as (password: string, salt: string, keylen: number) => Promise<Buffer>;

// Never store a password as plain text: store "salt:hash" instead.
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const hash = await scryptAsync(password, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}

// Columns we send back. password_hash is deliberately left out.
const PUBLIC_COLUMNS = 'id, email, name, created_at';

async function userExists(id: number): Promise<boolean> {
  return ((await pool.query('SELECT 1 FROM users WHERE id = $1', [id])).rowCount ?? 0) > 0;
}

export const usersRouter = Router();

// GET /users -> every user
usersRouter.get('/', async (req, res) => {
  const result = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM users ORDER BY created_at`);
  res.json(result.rows);
});

// GET /users/:id -> one user
usersRouter.get('/:id', async (req, res) => {
  const result = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [idParam(req)]);
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json(result.rows[0]);
});

// POST /users  body: { "email": "...", "password": "...", "name": "..." }
usersRouter.post('/', async (req, res) => {
  const { email, password, name } = parse(createUserSchema, req.body);
  const result = await pool.query(
    `INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING ${PUBLIC_COLUMNS}`,
    [email, await hashPassword(password), name ?? null],
  );
  res.status(201).json(result.rows[0]);
});

// PATCH /users/:id  body: any of { "email", "name", "password" }
usersRouter.patch('/:id', async (req, res) => {
  const id = idParam(req);
  const body = parse(updateUserSchema, req.body);
  const sets: string[] = [];
  const values: unknown[] = [];
  if (body.email !== undefined) {
    values.push(body.email);
    sets.push(`email = $${values.length}`);
  }
  if (body.name !== undefined) {
    values.push(body.name);
    sets.push(`name = $${values.length}`);
  }
  if (body.password !== undefined) {
    values.push(await hashPassword(body.password));
    sets.push(`password_hash = $${values.length}`);
  }
  values.push(id);
  const result = await pool.query(
    `UPDATE users SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING ${PUBLIC_COLUMNS}`,
    values,
  );
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json(result.rows[0]);
});

// DELETE /users/:id -> removes the user AND all their subscriptions, payments and settings
// (the database does that automatically because of ON DELETE CASCADE).
usersRouter.delete('/:id', async (req, res) => {
  const result = await pool.query(`DELETE FROM users WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`, [idParam(req)]);
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ deleted: result.rows[0] });
});

// GET /users/:id/summary -> totals for the Home "Monthly spend" card and the Insights screen
usersRouter.get('/:id/summary', async (req, res) => {
  const id = idParam(req);
  if (!(await userExists(id))) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json(await buildSummary(id));
});

// GET /users/:id/settings -> the user's preferences (defaults filled in)
usersRouter.get('/:id/settings', async (req, res) => {
  const id = idParam(req);
  if (!(await userExists(id))) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json(await getSettings(id));
});

// PATCH /users/:id/settings  body: any of
//   { "reminder_days_before": 3, "reminder_emails": false, "monthly_budget_cents": 15000, "home_currency": "RWF" }
// "monthly_budget_cents": null removes the budget.
usersRouter.patch('/:id/settings', async (req, res) => {
  const id = idParam(req);
  const changes = parse(updateSettingsSchema, req.body);
  if (!(await userExists(id))) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json(await saveSettings(id, changes));
});
