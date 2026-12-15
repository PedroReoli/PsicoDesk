CREATE TABLE IF NOT EXISTS care_reports (
  id TEXT PRIMARY KEY NOT NULL,
  patient_id TEXT NOT NULL REFERENCES patients(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  previous_id TEXT UNIQUE,
  snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(patient_id,author_id,id),
  FOREIGN KEY(patient_id,author_id,previous_id) REFERENCES care_reports(patient_id,author_id,id),
  CHECK (previous_id IS NULL OR previous_id<>id)
);
CREATE INDEX IF NOT EXISTS care_report_history ON care_reports(patient_id,author_id,created_at DESC);
CREATE TRIGGER IF NOT EXISTS immutable_care_report_update BEFORE UPDATE ON care_reports
BEGIN SELECT RAISE(ABORT,'immutable report'); END;
CREATE TRIGGER IF NOT EXISTS immutable_care_report_delete BEFORE DELETE ON care_reports
BEGIN SELECT RAISE(ABORT,'immutable report'); END;
