CREATE TABLE clinic_care_reports (
  clinic_id uuid NOT NULL,
  author_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  id uuid NOT NULL,
  previous_id uuid,
  ciphertext bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_id,author_id,patient_id,id),
  UNIQUE (clinic_id,author_id,patient_id,previous_id),
  FOREIGN KEY (clinic_id,author_id) REFERENCES clinic_staff(clinic_id,id),
  FOREIGN KEY (clinic_id,patient_id) REFERENCES clinic_entries(clinic_id,id),
  FOREIGN KEY (clinic_id,author_id,patient_id,previous_id)
    REFERENCES clinic_care_reports(clinic_id,author_id,patient_id,id),
  CHECK (previous_id IS DISTINCT FROM id)
);
CREATE INDEX clinic_care_reports_history
  ON clinic_care_reports(clinic_id,author_id,patient_id,created_at DESC,id DESC);
CREATE TRIGGER care_report_integrity BEFORE UPDATE OR DELETE ON clinic_care_reports
  FOR EACH ROW EXECUTE FUNCTION healthly_guard_restricted_note();
