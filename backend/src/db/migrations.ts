import { readdir, readFile } from 'node:fs/promises';
import type pg from 'pg';

// Applies every .sql file in /migrations that hasn't run yet, in filename order
// (001_..., 002_...). The schema_migrations table remembers which ones ran.
// Used by `npm run db:migrate` and by the automated tests (on the test database).
//
// Rule: never edit a migration that already ran. To change the schema, add a new file.

const migrationsDir = new URL('../../migrations/', import.meta.url);

export async function runMigrations(pool: pg.Pool, log: (message: string) => void = console.log): Promise<number> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const applied = new Set(
    (await pool.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((row) => row.name),
  );
  const files = (await readdir(migrationsDir)).filter((file) => file.endsWith('.sql')).sort();
  const pending = files.filter((file) => !applied.has(file));

  for (const file of pending) {
    const sql = await readFile(new URL(file, migrationsDir), 'utf8');
    const client = await pool.connect();
    try {
      // All or nothing: if any statement fails, none of the file is applied.
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      log(`Applied ${file}`);
    } catch (error) {
      await client.query('ROLLBACK');
      log(`Failed on ${file}; nothing from it was applied.`);
      throw error;
    } finally {
      client.release();
    }
  }
  return pending.length;
}
