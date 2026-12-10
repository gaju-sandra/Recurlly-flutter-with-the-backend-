import { runMigrations } from './migrations.js';
import { pool } from './pool.js';

// `npm run db:migrate`: applies any new files from /migrations to the database in DATABASE_URL.
const count = await runMigrations(pool);
console.log(count ? `Done: ${count} migration(s) applied.` : 'Database is up to date.');
await pool.end();
