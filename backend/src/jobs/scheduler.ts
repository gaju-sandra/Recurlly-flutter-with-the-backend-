import { runBudgetAlerts } from './budget-alerts.js';
import { runRenewalReminders } from './renewal-reminders.js';

/** Runs every background check now, then once an hour while the server is up. */
export function scheduleBackgroundJobs(): void {
  const run = async () => {
    try {
      const reminders = await runRenewalReminders();
      if (reminders.sent.length + reminders.failed.length > 0) console.log('[reminders]', JSON.stringify(reminders));
      const budget = await runBudgetAlerts();
      if (budget.sent.length + budget.failed.length > 0) console.log('[budget alerts]', JSON.stringify(budget));
    } catch (error) {
      console.error('[background jobs] run failed:', error);
    }
  };
  void run();
  setInterval(run, 60 * 60 * 1000);
}
