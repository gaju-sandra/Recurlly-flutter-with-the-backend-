import pg from 'pg';

// DATABASE_URL comes from the .env file (loaded by `--env-file=.env` in package.json).
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is missing. Copy .env.example to .env and fill it in.');
}

// A pool keeps a few connections open and lends them out per query,
// instead of opening a new connection for every request.
export const pool = new pg.Pool({ connectionString });
