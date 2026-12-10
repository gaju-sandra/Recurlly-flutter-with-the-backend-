import type pg from 'pg';
import { pool } from '../db/pool.js';

// Per-user preferences, stored as key/value rows in user_settings.
// Values are saved as JSON text so numbers, booleans and null keep their type.

export interface UserSettings {
  /** How many days before a renewal the reminder email goes out. */
  reminder_days_before: number;
  /** false = no reminder or budget emails at all. */
  reminder_emails: boolean;
  /** Monthly spending limit in cents, or null for no budget. */
  monthly_budget_cents: number | null;
  /** Currency used for totals and the budget, e.g. "USD" or "RWF". */
  home_currency: string;
}

export function defaultSettings(): UserSettings {
  return {
    reminder_days_before: Number(process.env.REMINDER_DAYS_BEFORE ?? 2),
    reminder_emails: true,
    monthly_budget_cents: null,
    home_currency: 'USD',
  };
}

const KEYS = Object.keys(defaultSettings()) as (keyof UserSettings)[];

/** Settings for several users at once (one query), defaults filled in. */
export async function getSettingsForUsers(userIds: number[], db: pg.Pool | pg.PoolClient = pool): Promise<Map<number, UserSettings>> {
  const result = new Map<number, UserSettings>();
  for (const id of userIds) result.set(id, defaultSettings());
  if (userIds.length === 0) return result;

  const { rows } = await db.query<{ user_id: number; key: string; value: string }>(
    'SELECT user_id, key, value FROM user_settings WHERE user_id = ANY($1)',
    [userIds],
  );
  for (const row of rows) {
    const settings = result.get(row.user_id);
    if (settings && (KEYS as string[]).includes(row.key)) {
      (settings as unknown as Record<string, unknown>)[row.key] = JSON.parse(row.value);
    }
  }
  return result;
}

export async function getSettings(userId: number): Promise<UserSettings> {
  return (await getSettingsForUsers([userId])).get(userId)!;
}

/** Saves the given settings. A value equal to the default is removed, so defaults can change later. */
export async function saveSettings(userId: number, changes: Partial<UserSettings>): Promise<UserSettings> {
  const defaults = defaultSettings();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined) continue;
      if (value === defaults[key as keyof UserSettings]) {
        await client.query('DELETE FROM user_settings WHERE user_id = $1 AND key = $2', [userId, key]);
      } else {
        await client.query(
          `INSERT INTO user_settings (user_id, key, value) VALUES ($1, $2, $3)
           ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value`,
          [userId, key, JSON.stringify(value)],
        );
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return getSettings(userId);
}
