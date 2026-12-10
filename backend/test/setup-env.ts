// Imported FIRST by every test (through helpers.ts), before any app code runs.
// Points the app at a separate database, "<your database>_test", so tests can wipe it freely
// without ever touching your real data, and switches emails to the in-memory outbox.

const real = process.env.DATABASE_URL;
if (!real) throw new Error('DATABASE_URL is missing. Tests read it from .env to find your Postgres server.');

const url = new URL(real);
const realName = decodeURIComponent(url.pathname.slice(1));
url.pathname = `/${realName}_test`;

process.env.DATABASE_URL = url.toString();
process.env.NODE_ENV = 'test';
process.env.REMINDER_DAYS_BEFORE = '2';
delete process.env.SMTP_HOST;

export const TEST_DATABASE_URL = url.toString();
