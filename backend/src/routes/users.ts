import { Router } from 'express';
import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { pool } from '../db/pool.js';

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

export const usersRouter = Router();

// GET /users -> every user
usersRouter.get('/', async (req, res) => {
  const result = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM users ORDER BY created_at`);
  res.json(result.rows);
});

// GET /users/:id -> one user
usersRouter.get('/:id', async (req, res) => {
  const result = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [req.params.id]);
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json(result.rows[0]);
});

// POST /users  body: { "email": "...", "password": "...", "name": "..." }
usersRouter.post('/', async (req, res) => {
  const { email, password, name } = req.body ?? {};
  if (typeof email !== 'string' || !email.includes('@')) {
    res.status(400).json({ error: 'email is required and must look like an email' });
    return;
  }
  if (typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ error: 'password is required (at least 6 characters)' });
    return;
  }
  const result = await pool.query(
    `INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING ${PUBLIC_COLUMNS}`,
    [email.toLowerCase(), await hashPassword(password), name ?? null],
  );
  res.status(201).json(result.rows[0]);
});

// PATCH /users/:id  body: any of { "email", "name", "password" }
usersRouter.patch('/:id', async (req, res) => {
  const { email, name, password } = req.body ?? {};
  const sets: string[] = [];
  const values: unknown[] = [];

  if (email !== undefined) {
    values.push(String(email).toLowerCase());
    sets.push(`email = $${values.length}`);
  }
  if (name !== undefined) {
    values.push(name);
    sets.push(`name = $${values.length}`);
  }
  if (password !== undefined) {
    if (typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'password must be at least 6 characters' });
      return;
    }
    values.push(await hashPassword(password));
    sets.push(`password_hash = $${values.length}`);
  }
  if (sets.length === 0) {
    res.status(400).json({ error: 'Send at least one of: email, name, password' });
    return;
  }

  values.push(req.params.id);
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
  const result = await pool.query(`DELETE FROM users WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`, [req.params.id]);
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ deleted: result.rows[0] });
});
