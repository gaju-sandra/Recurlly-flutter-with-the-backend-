import pg from 'pg';

// Creates the database named in DATABASE_URL (e.g. "recurrly_db") if it doesn't exist yet.
// You can't create a database while connected to it, so we connect to the built-in
// "postgres" database first, the same one pgAdmin uses.

const url = new URL(process.env.DATABASE_URL ?? '');
const databaseName = decodeURIComponent(url.pathname.slice(1));
if (!databaseName) {
  throw new Error('DATABASE_URL is missing or has no database name. Check your .env file.');
}

url.pathname = '/postgres';
const client = new pg.Client({ connectionString: url.toString() });
await client.connect();

try {
  const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
  if (existing.rowCount) {
    console.log(`Database "${databaseName}" already exists.`);
  } else {
    // Names can't be passed as $1 parameters, so quote it safely as an identifier.
    await client.query(`CREATE DATABASE ${client.escapeIdentifier(databaseName)}`);
    console.log(`Created database "${databaseName}".`);
  }
} finally {
  await client.end();
}
