CREATE TABLE IF NOT EXISTS care_summary (
 patient_id TEXT NOT NULL REFERENCES patients(id),
 author_id TEXT NOT NULL REFERENCES users(id),
 id TEXT PRIMARY KEY NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('allergies','medications')),
 previous_id TEXT UNIQUE,
 version INTEGER NOT NULL CHECK(version>0),
 snapshot TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(patient_id,kind,id),
 UNIQUE(patient_id,kind,version),
 CHECK ((version>1 AND previous_id IS NOT NULL AND id<>previous_id) OR (version=1 AND previous_id IS NULL)),
 FOREIGN KEY(patient_id,kind,previous_id) REFERENCES care_summary(patient_id,kind,id)
);
CREATE TRIGGER IF NOT EXISTS summary_no_update BEFORE UPDATE ON care_summary
BEGIN SELECT RAISE(ABORT,'immutable summary'); END;
CREATE TRIGGER IF NOT EXISTS summary_no_delete BEFORE DELETE ON care_summary
BEGIN SELECT RAISE(ABORT,'immutable summary'); END;
