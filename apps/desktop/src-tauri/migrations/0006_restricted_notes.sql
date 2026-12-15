-- Only the SQLCipher database and its full backups contain these rows.
CREATE TABLE IF NOT EXISTS restricted_notes (
  id TEXT PRIMARY KEY NOT NULL,
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body_ciphertext TEXT NOT NULL,
  amendment_of TEXT,
  content_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(patient_id,author_id,id),
  FOREIGN KEY(patient_id,author_id,amendment_of) REFERENCES restricted_notes(patient_id,author_id,id),
  CHECK(amendment_of IS NULL OR amendment_of<>id)
);
CREATE INDEX IF NOT EXISTS restricted_history ON restricted_notes(patient_id,author_id,created_at DESC);
CREATE TRIGGER IF NOT EXISTS restricted_immutable_update BEFORE UPDATE ON restricted_notes
BEGIN SELECT RAISE(ABORT,'immutable note'); END;
CREATE TRIGGER IF NOT EXISTS restricted_immutable_delete BEFORE DELETE ON restricted_notes
BEGIN SELECT RAISE(ABORT,'immutable note'); END;
