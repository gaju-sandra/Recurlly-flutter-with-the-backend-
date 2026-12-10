import { daysBetween, nextRenewalDate, today, type Frequency } from './dates.js';

// Money and renewal math shared by routes and background jobs.

export interface BillableRow {
  id: number;
  name: string;
  price_cents: number;
  currency: string;
  frequency: Frequency;
  status: string;
  start_date: string;
  trial_ends_at: string | null;
  category: string | null;
}

/**
 * The next date this subscription will charge, or null if it won't (paused / cancelled).
 * For a trial, the first charge happens when the trial ends.
 */
export function nextChargeDate(row: Pick<BillableRow, 'status' | 'start_date' | 'trial_ends_at' | 'frequency'>, from = today()): string | null {
  if (row.status === 'active') return nextRenewalDate(row.start_date, row.frequency, from);
  if (row.status === 'trial') return nextRenewalDate(row.trial_ends_at ?? row.start_date, row.frequency, from);
  return null;
}

/** What the subscription costs per month on average, in cents (not rounded). */
export function monthlyCents(row: Pick<BillableRow, 'price_cents' | 'frequency'>): number {
  switch (row.frequency) {
    case 'weekly':
      return (row.price_cents * 52) / 12;
    case 'monthly':
      return row.price_cents;
    case 'quarterly':
      return row.price_cents / 3;
    case 'yearly':
      return row.price_cents / 12;
  }
}

/** Adds next_renewal_date and days_left (both null if it won't renew) to a subscription row. */
export function withRenewal<T extends Pick<BillableRow, 'status' | 'start_date' | 'trial_ends_at' | 'frequency'>>(row: T, from = today()) {
  const next = nextChargeDate(row, from);
  return { ...row, next_renewal_date: next, days_left: next === null ? null : daysBetween(from, next) };
}

/** CHAR(3) columns come back padded; tidy them. */
export const cleanCurrency = (currency: string) => currency.trim().toUpperCase();
