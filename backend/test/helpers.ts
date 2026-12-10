import { TEST_DATABASE_URL } from './setup-env.js'; // must stay the first import
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { createApp } from '../src/app.js';
import { runMigrations } from '../src/db/migrations.js';
import { pool } from '../src/db/pool.js';
import { outbox } from '../src/lib/mailer.js';

export { outbox, pool };

let server: Server;
let baseUrl: string;

/** Creates the test database if needed, migrates it, and starts the app on a free port. */
export async function startServer(): Promise<void> {
  const admin = new URL(TEST_DATABASE_URL);
  const dbName = decodeURIComponent(admin.pathname.slice(1));
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (!exists.rowCount) await client.query(`CREATE DATABASE ${client.escapeIdentifier(dbName)}`);
  } finally {
    await client.end();
  }
  await runMigrations(pool, () => {});

  server = createApp().listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function stopServer(): Promise<void> {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await pool.end();
}

/** Empties every table and restarts ids at 1, so each test starts from nothing. */
export async function resetDatabase(): Promise<void> {
  await pool.query(`
    TRUNCATE users, subscriptions, payments, user_settings, reminders_sent, price_changes, budget_alerts_sent
    RESTART IDENTITY CASCADE
  `);
  outbox.length = 0;
}

/** Calls the API like Postman would. Returns the status code and parsed JSON body. */
export async function api(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(baseUrl + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

/** Creates a user and returns its id. */
export async function createUser(email = 'sandra@example.com', name = 'Sandra'): Promise<number> {
  const res = await api('POST', '/users', { email, password: 'secret123', name });
  if (res.status !== 201) throw new Error(`createUser failed: ${JSON.stringify(res.body)}`);
  return res.body.id;
}

/** Creates a subscription (sensible defaults, override any field) and returns the response body. */
export async function createSubscription(userId: number, fields: Record<string, unknown> = {}): Promise<any> {
  const res = await api('POST', '/subscriptions', {
    user_id: userId,
    name: 'Netflix',
    price_cents: 1799,
    frequency: 'monthly',
    status: 'active',
    start_date: '2026-01-15',
    ...fields,
  });
  if (res.status !== 201) throw new Error(`createSubscription failed: ${JSON.stringify(res.body)}`);
  return res.body;
}
