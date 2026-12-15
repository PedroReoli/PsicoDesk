CREATE TABLE IF NOT EXISTS group_amendments(
 id TEXT PRIMARY KEY NOT NULL,
 session_id TEXT NOT NULL REFERENCES group_sessions(id),
 version INTEGER NOT NULL CHECK(version BETWEEN 1 AND 2147483647),
 snapshot TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(session_id,version)
);
CREATE TRIGGER IF NOT EXISTS group_amendment_no_update BEFORE UPDATE ON group_amendments
BEGIN SELECT RAISE(ABORT,'immutable group amendment'); END;
CREATE TRIGGER IF NOT EXISTS group_amendment_no_delete BEFORE DELETE ON group_amendments
BEGIN SELECT RAISE(ABORT,'immutable group amendment'); END;
