import express, { type ErrorRequestHandler } from 'express';
import { scheduleRenewalReminders } from './jobs/renewal-reminders.js';
import { emailEnabled } from './lib/mailer.js';
import { remindersRouter } from './routes/reminders.js';
import { subscriptionsRouter } from './routes/subscriptions.js';
import { usersRouter } from './routes/users.js';

// Create the server application.
const app = express();

// Read JSON request bodies (needed for POST and PATCH).
app.use(express.json());

// A test route: GET /health answers with a small JSON object.
app.get('/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

app.use('/users', usersRouter);
app.use('/subscriptions', subscriptionsRouter);
app.use('/reminders', remindersRouter);

// Anything else -> 404.
app.use((req, res) => {
  res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
});

// Turns database errors into clear 400 answers instead of a generic 500.
// Postgres error codes: https://www.postgresql.org/docs/current/errcodes-appendix.html
const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  const messages: Record<string, string> = {
    '23505': 'That value already exists (must be unique)',
    '23503': 'Referenced row does not exist (check user_id)',
    '23514': 'A value is not allowed (check frequency, status, price_cents)',
    '23502': 'A required field is missing',
    '22P02': 'Invalid value format (for example an id that is not a number)',
    '22007': 'Invalid date format (use YYYY-MM-DD)',
    '22008': 'Invalid date',
  };
  if (error?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Body is not valid JSON' });
    return;
  }
  const message = messages[error?.code];
  if (message) {
    res.status(400).json({ error: message, detail: error.detail ?? error.message });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Something went wrong on the server' });
};
app.use(errorHandler);

const PORT = 4000;

// '0.0.0.0' = accept connections from other devices on your Wi-Fi, not just this PC.
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Recurrly API listening on http://localhost:${PORT}`);
  console.log(emailEnabled ? 'Reminder emails: ON (SMTP configured)' : 'Reminder emails: preview only (set SMTP_HOST in .env to send)');
  scheduleRenewalReminders();
});
