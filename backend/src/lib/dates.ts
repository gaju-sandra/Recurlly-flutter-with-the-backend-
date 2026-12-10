// Date helpers that work on plain "YYYY-MM-DD" strings (the format the database returns).
// All math is done in UTC so time zones and daylight saving can't shift a day.

export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

function parse(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function format(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Today's date on this server, as "YYYY-MM-DD". */
export function today(): string {
  return new Date().toLocaleDateString('en-CA'); // en-CA formats as YYYY-MM-DD
}

export function addDays(date: string, days: number): string {
  const d = parse(date);
  d.setUTCDate(d.getUTCDate() + days);
  return format(d);
}

// Adds months without overflowing: Jan 31 + 1 month = Feb 28 (or 29), not March 3.
function addMonths(start: Date, months: number): Date {
  const y = start.getUTCFullYear();
  const m = start.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(start.getUTCDate(), lastDay)));
}

// The n-th billing date after the start date (n = 0 is the start date itself).
// Always counted from the start date, so a subscription that started on the 31st
// keeps renewing on the 31st whenever the month has one.
function billingDate(start: Date, frequency: Frequency, n: number): Date {
  switch (frequency) {
    case 'weekly': {
      const d = new Date(start);
      d.setUTCDate(d.getUTCDate() + 7 * n);
      return d;
    }
    case 'monthly':
      return addMonths(start, n);
    case 'quarterly':
      return addMonths(start, 3 * n);
    case 'yearly':
      return addMonths(start, 12 * n);
  }
}

/** The next date (today or later) this subscription will be charged. */
export function nextRenewalDate(startDate: string, frequency: Frequency, from: string = today()): string {
  const start = parse(startDate);
  const target = parse(from);
  let n = 0;
  let date = start;
  while (date < target) {
    n += 1;
    date = billingDate(start, frequency, n);
  }
  return format(date);
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);
}

/** First day of the month of `date`, e.g. 2026-12-10 -> 2026-12-01. */
export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}
