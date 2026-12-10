-- 003: remember which reminder emails were already sent, so nobody gets the same email twice.
-- One row per subscription, per kind of reminder, per due date.
--   kind = 'renewal'   -> "Netflix renews in 2 days"
--   kind = 'trial_end' -> "Your free trial of Figma ends in 2 days"

CREATE TABLE reminders_sent (
  subscription_id INTEGER NOT NULL REFERENCES subscriptions (id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('renewal', 'trial_end')),
  due_date        DATE NOT NULL,
  sent_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (subscription_id, kind, due_date)
);
