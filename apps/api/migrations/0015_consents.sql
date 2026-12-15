CREATE TABLE clinic_consents (
  clinic_id uuid NOT NULL,
  id uuid NOT NULL,
  patient_id uuid NOT NULL,
  author_id uuid NOT NULL,
  revokes uuid,
  ciphertext bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (clinic_id,id),
  UNIQUE (clinic_id,patient_id,id),
  UNIQUE (clinic_id,revokes),
  CHECK (revokes IS NULL OR revokes<>id),
  FOREIGN KEY (clinic_id,patient_id,revokes)
    REFERENCES clinic_consents(clinic_id,patient_id,id),
  FOREIGN KEY (clinic_id,patient_id) REFERENCES clinic_entries(clinic_id,id),
  FOREIGN KEY (clinic_id,author_id) REFERENCES clinic_staff(clinic_id,id)
);
CREATE INDEX clinic_consent_history ON clinic_consents(clinic_id,patient_id,created_at DESC,id DESC);
CREATE TRIGGER consent_integrity BEFORE UPDATE OR DELETE ON clinic_consents
  FOR EACH ROW EXECUTE FUNCTION healthly_guard_restricted_note();
