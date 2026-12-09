import pg from 'pg';

// DATABASE_URL comes from the .env file (loaded by `--env-file=.env` in package.json).
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is missing. Copy .env.example to .env and fill it in.');
}

// Return DATE columns (start_date, due_date...) as plain "YYYY-MM-DD" strings.
// By default pg turns them into JS Dates at local midnight, which can shift the day in JSON.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

// A pool keeps a few connections open and lends them out per query,
// instead of opening a new connection for every request.
export const pool = new pg.Pool({ connectionString });
