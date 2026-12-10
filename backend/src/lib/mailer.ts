import nodemailer from 'nodemailer';

// Sends email through any SMTP server (Gmail, Outlook, Brevo, Mailtrap...).
// The settings come from .env. If SMTP_HOST is empty, emails are NOT sent:
// they are printed in the terminal instead, so you can develop without an email account.
// During automated tests (NODE_ENV=test) emails are only collected in `outbox`.

const isTest = process.env.NODE_ENV === 'test';
const host = isTest ? undefined : process.env.SMTP_HOST;
const port = Number(process.env.SMTP_PORT ?? 587);
const from = process.env.MAIL_FROM ?? 'Recurrly <no-reply@recurrly.local>';

const transport = host
  ? nodemailer.createTransport({
      host,
      port,
      secure: port === 465, // 465 = encrypted from the start; 587 upgrades with STARTTLS
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })
  : null;

export const emailEnabled = transport !== null;

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Emails "sent" during tests, so tests can check them. */
export const outbox: Email[] = [];

export async function sendEmail(email: Email): Promise<void> {
  if (isTest) {
    outbox.push(email);
    return;
  }
  if (!transport) {
    console.log(`\n[email preview, not sent] To: ${email.to}\nSubject: ${email.subject}\n${email.text}\n`);
    return;
  }
  await transport.sendMail({ from, ...email });
}
