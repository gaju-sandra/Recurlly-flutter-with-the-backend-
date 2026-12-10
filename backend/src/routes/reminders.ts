import { Router } from 'express';
import { runRenewalReminders } from '../jobs/renewal-reminders.js';

// Development helper: run the reminder check on demand from Postman instead of waiting an hour.
// POST /reminders/run                       -> check as of today
// POST /reminders/run  { "date": "2026-12-10" } -> pretend today is that date
// Turned off when NODE_ENV=production, because anyone could trigger emails with it.

export const remindersRouter = Router();

remindersRouter.post('/run', async (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    res.status(404).json({ error: 'Not available in production' });
    return;
  }
  const date = req.body?.date;
  if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
    res.status(400).json({ error: 'date must look like YYYY-MM-DD' });
    return;
  }
  res.json(await runRenewalReminders(date));
});
