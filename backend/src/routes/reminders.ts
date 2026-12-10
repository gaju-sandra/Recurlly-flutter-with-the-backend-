import { Router } from 'express';
import { runBudgetAlerts } from '../jobs/budget-alerts.js';
import { runRenewalReminders } from '../jobs/renewal-reminders.js';
import { dateString, parse } from '../lib/validate.js';
import { z } from 'zod';

// Development helper: run the email checks on demand from Postman instead of waiting an hour.
// POST /reminders/run                            -> check as of today
// POST /reminders/run  { "date": "2026-12-10" }  -> pretend today is that date
// Turned off when NODE_ENV=production, because anyone could trigger emails with it.

export const remindersRouter = Router();

remindersRouter.post('/run', async (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    res.status(404).json({ error: 'Not available in production' });
    return;
  }
  const { date } = parse(z.object({ date: dateString.optional() }), req.body);
  res.json({ renewals: await runRenewalReminders(date), budget_alerts: await runBudgetAlerts(date) });
});
