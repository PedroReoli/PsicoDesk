CREATE TABLE IF NOT EXISTS observations (
 id TEXT PRIMARY KEY NOT NULL,
 patient_id TEXT NOT NULL REFERENCES patients(id),
 author_id TEXT NOT NULL REFERENCES users(id),
 voids TEXT UNIQUE CHECK (voids IS NULL OR voids<>id),
 snapshot TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(patient_id,author_id,id),
 FOREIGN KEY(patient_id,author_id,voids) REFERENCES observations(patient_id,author_id,id)
);
CREATE INDEX IF NOT EXISTS observation_history ON observations(patient_id,created_at DESC,id DESC);
CREATE TRIGGER IF NOT EXISTS observation_no_update BEFORE UPDATE ON observations
BEGIN SELECT RAISE(ABORT,'immutable observation'); END;
CREATE TRIGGER IF NOT EXISTS observation_no_delete BEFORE DELETE ON observations
BEGIN SELECT RAISE(ABORT,'immutable observation'); END;
