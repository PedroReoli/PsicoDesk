ALTER TABLE clinic_staff
  ADD COLUMN mfa_active bytea,
  ADD COLUMN mfa_pending bytea,
  ADD COLUMN mfa_failures smallint NOT NULL DEFAULT 0 CHECK (mfa_failures BETWEEN 0 AND 5),
  ADD COLUMN mfa_locked_until timestamptz;
