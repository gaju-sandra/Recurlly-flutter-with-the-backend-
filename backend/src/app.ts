import express, { type ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { brandsRouter } from './routes/brands.js';
import { paymentsRouter } from './routes/payments.js';
import { remindersRouter } from './routes/reminders.js';
import { subscriptionsRouter } from './routes/subscriptions.js';
import { usersRouter } from './routes/users.js';

// Builds the Express app without starting it. index.ts starts it for real;
// the automated tests start their own copy on a random port.
export function createApp() {
  const app = express();

  // Read JSON request bodies (needed for POST and PATCH).
  app.use(express.json());

  // A test route: GET /health answers with a small JSON object.
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  app.use('/users', usersRouter);
  app.use('/subscriptions', subscriptionsRouter);
  app.use('/payments', paymentsRouter);
  app.use('/brands', brandsRouter);
  app.use('/reminders', remindersRouter);

  // Anything else -> 404.
  app.use((req, res) => {
    res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
  });

  app.use(errorHandler);
  return app;
}

// Turns errors into clear answers instead of a generic 500.
// Postgres error codes: https://www.postgresql.org/docs/current/errcodes-appendix.html
const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (error instanceof ZodError) {
    const issues = error.issues.map((issue) => ({
      field: issue.path.join('.') || null,
      message: issue.message,
    }));
    res.status(400).json({
      error: issues.map((i) => (i.field ? `${i.field}: ${i.message}` : i.message)).join('; '),
      issues,
    });
    return;
  }
  if (error?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Body is not valid JSON' });
    return;
  }
  const messages: Record<string, string> = {
    '23505': 'That value already exists (must be unique)',
    '23503': 'Referenced row does not exist (check user_id)',
    '23514': 'A value is not allowed',
    '23502': 'A required field is missing',
    '22P02': 'Invalid value format',
    '22007': 'Invalid date format (use YYYY-MM-DD)',
    '22008': 'Invalid date',
  };
  const message = messages[error?.code];
  if (message) {
    res.status(400).json({ error: message, detail: error.detail ?? error.message });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Something went wrong on the server' });
};
