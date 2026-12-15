CREATE TABLE IF NOT EXISTS consents (
 id TEXT PRIMARY KEY NOT NULL,
 patient_id TEXT NOT NULL REFERENCES patients(id),
 author_id TEXT NOT NULL REFERENCES users(id),
 revokes TEXT UNIQUE CHECK (revokes IS NULL OR revokes<>id),
 snapshot TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(patient_id,id),
 FOREIGN KEY(patient_id,revokes) REFERENCES consents(patient_id,id)
);
CREATE INDEX IF NOT EXISTS consent_history ON consents(patient_id,created_at DESC,id DESC);
CREATE TRIGGER IF NOT EXISTS consent_no_update BEFORE UPDATE ON consents
BEGIN SELECT RAISE(ABORT,'immutable consent'); END;
CREATE TRIGGER IF NOT EXISTS consent_no_delete BEFORE DELETE ON consents
BEGIN SELECT RAISE(ABORT,'immutable consent'); END;
