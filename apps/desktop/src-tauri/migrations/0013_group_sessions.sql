CREATE TABLE IF NOT EXISTS group_sessions(
 id TEXT PRIMARY KEY NOT NULL,
 author_id TEXT NOT NULL REFERENCES users(id),
 snapshot TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS group_session_author ON group_sessions(author_id,created_at DESC,id DESC);
CREATE TRIGGER IF NOT EXISTS group_no_update BEFORE UPDATE ON group_sessions
BEGIN SELECT RAISE(ABORT,'immutable group session'); END;
CREATE TRIGGER IF NOT EXISTS group_no_delete BEFORE DELETE ON group_sessions
BEGIN SELECT RAISE(ABORT,'immutable group session'); END;
