CREATE TABLE clinic_observations (
  clinic_id uuid NOT NULL,
  id uuid NOT NULL,
  patient_id uuid NOT NULL,
  author_id uuid NOT NULL,
  voids uuid,
  ciphertext bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (clinic_id,id),
  UNIQUE (clinic_id,patient_id,author_id,id),
  UNIQUE (clinic_id,voids),
  CHECK (voids IS NULL OR voids<>id),
  FOREIGN KEY (clinic_id,patient_id,author_id,voids)
    REFERENCES clinic_observations(clinic_id,patient_id,author_id,id),
  FOREIGN KEY (clinic_id,patient_id) REFERENCES clinic_entries(clinic_id,id),
  FOREIGN KEY (clinic_id,author_id) REFERENCES clinic_staff(clinic_id,id)
);
CREATE INDEX clinic_observation_history ON clinic_observations(clinic_id,patient_id,created_at DESC,id DESC);
CREATE TRIGGER observation_integrity BEFORE UPDATE OR DELETE ON clinic_observations
  FOR EACH ROW EXECUTE FUNCTION healthly_guard_restricted_note();
