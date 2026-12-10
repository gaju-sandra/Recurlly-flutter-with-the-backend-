import { createApp } from './app.js';
import { scheduleBackgroundJobs } from './jobs/scheduler.js';
import { emailEnabled } from './lib/mailer.js';

const app = createApp();
const PORT = 4000;

// '0.0.0.0' = accept connections from other devices on your Wi-Fi, not just this PC.
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Recurrly API listening on http://localhost:${PORT}`);
  console.log(
    emailEnabled ? 'Emails: ON (SMTP configured)' : 'Emails: preview only (set SMTP_HOST in .env to send)',
  );
  scheduleBackgroundJobs();
});
