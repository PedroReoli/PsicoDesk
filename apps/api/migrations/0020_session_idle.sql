-- Existing sessions have no trustworthy activity timestamp. Require a fresh login.
ALTER TABLE clinic_sessions ADD COLUMN last_activity_at timestamptz;
DELETE FROM clinic_sessions;
ALTER TABLE clinic_sessions ALTER COLUMN last_activity_at SET NOT NULL,
  ALTER COLUMN last_activity_at SET DEFAULT clock_timestamp();
