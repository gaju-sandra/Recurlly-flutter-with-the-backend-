import { z } from 'zod';
import type { Request } from 'express';

// Rules for every request body and URL parameter, in one place.
// If something is wrong, zod throws a ZodError and the error handler in app.ts
// turns it into a 400 answer listing each bad field, e.g. "price_cents: must be a whole number".

export const FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
export const STATUSES = ['active', 'trial', 'paused', 'cancelled'] as const;

// "YYYY-MM-DD" that is also a real calendar day (rejects 2026-02-30).
export const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date like 2026-12-31')
  .refine((d) => {
    const parsed = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
  }, 'is not a real date');

const cents = z.number({ error: 'must be a number' }).int('must be a whole number (in cents)').nonnegative('cannot be negative');
const currency = z
  .string()
  .regex(/^[A-Za-z]{3}$/, 'must be a 3-letter code like USD or RWF')
  .transform((c) => c.toUpperCase());
const optionalText = (max: number) => z.string().trim().max(max, `must be at most ${max} characters`).nullable().optional();
const id = z.coerce.number({ error: 'must be a number' }).int('must be a whole number').positive('must be positive');

// ---------- subscriptions ----------
const subscriptionFields = {
  name: z.string({ error: 'is required' }).trim().min(1, 'cannot be empty').max(100, 'must be at most 100 characters'),
  price_cents: cents,
  currency: currency.optional(),
  frequency: z.enum(FREQUENCIES, { error: `must be one of: ${FREQUENCIES.join(', ')}` }),
  status: z.enum(STATUSES, { error: `must be one of: ${STATUSES.join(', ')}` }),
  category: optionalText(50),
  plan: optionalText(50),
  payment_method: optionalText(50),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a hex color like #ea7a53').nullable().optional(),
  start_date: dateString,
  trial_ends_at: dateString.nullable().optional(),
  notes: optionalText(1000),
};

export const createSubscriptionSchema = z.object({ user_id: id, ...subscriptionFields });

export const updateSubscriptionSchema = z
  .object(subscriptionFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'send at least one field to change');

export const listSubscriptionsQuery = z.object({
  user_id: id.optional(),
  // ?status=active or ?status=active,trial
  status: z
    .string()
    .transform((s) => s.split(',').map((x) => x.trim()))
    .pipe(z.array(z.enum(STATUSES, { error: `must be one of: ${STATUSES.join(', ')}` })))
    .optional(),
  category: z.string().optional(),
  q: z.string().trim().min(1).optional(),
  sort: z.enum(['created', 'name', 'price', 'next_renewal'], { error: 'must be one of: created, name, price, next_renewal' }).default('created'),
  order: z.enum(['asc', 'desc'], { error: 'must be asc or desc' }).default('asc'),
});

export const upcomingQuery = z.object({
  user_id: id.optional(),
  days: z.coerce.number().int().min(0).max(365, 'must be 365 or less').default(7),
});

// ---------- users ----------
export const createUserSchema = z.object({
  email: z.email('must be a valid email').transform((e) => e.toLowerCase()),
  password: z.string({ error: 'is required' }).min(6, 'must be at least 6 characters'),
  name: optionalText(100),
});

export const updateUserSchema = createUserSchema
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'send at least one of: email, name, password');

// ---------- payments ----------
export const createPaymentSchema = z.object({
  due_date: dateString.optional(),
  amount_cents: cents.optional(),
  currency: currency.optional(),
});

// ---------- settings ----------
export const updateSettingsSchema = z
  .object({
    reminder_days_before: z.number().int('must be a whole number').min(0).max(30, 'must be 30 or less'),
    reminder_emails: z.boolean({ error: 'must be true or false' }),
    monthly_budget_cents: cents.nullable(),
    home_currency: currency,
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'send at least one setting to change');

// ---------- helpers ----------
/** Reads and validates req.params.id (or another param name). */
export function idParam(req: Request, name = 'id'): number {
  return z.object({ [name]: id }).parse(req.params)[name] as number;
}

/** Validates data against a schema; throws a ZodError (turned into a 400) if invalid. */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  return schema.parse(data ?? {});
}
