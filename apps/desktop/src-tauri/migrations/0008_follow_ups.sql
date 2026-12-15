CREATE TABLE IF NOT EXISTS follow_ups (
 id TEXT PRIMARY KEY NOT NULL,
 patient_id TEXT NOT NULL REFERENCES patients(id),
 author_id TEXT NOT NULL REFERENCES users(id),
 assignee_id TEXT NOT NULL REFERENCES users(id),
 task_id TEXT NOT NULL,
 previous_id TEXT UNIQUE,
 due_date TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('open','done','cancelled')),
 snapshot TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(patient_id,task_id,id),
 CHECK ((previous_id IS NULL AND task_id=id AND state='open') OR
        (previous_id IS NOT NULL AND previous_id<>id AND task_id<>id)),
 FOREIGN KEY(patient_id,task_id,previous_id) REFERENCES follow_ups(patient_id,task_id,id)
);
CREATE INDEX IF NOT EXISTS follow_up_queue ON follow_ups(due_date,id);
CREATE INDEX IF NOT EXISTS follow_up_history ON follow_ups(patient_id,task_id,created_at DESC);
CREATE TRIGGER IF NOT EXISTS follow_up_no_update BEFORE UPDATE ON follow_ups
BEGIN SELECT RAISE(ABORT,'immutable follow-up'); END;
CREATE TRIGGER IF NOT EXISTS follow_up_no_delete BEFORE DELETE ON follow_ups
BEGIN SELECT RAISE(ABORT,'immutable follow-up'); END;
