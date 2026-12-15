CREATE TABLE clinic_follow_ups (
  clinic_id uuid NOT NULL,
  id uuid NOT NULL,
  patient_id uuid NOT NULL,
  task_id uuid NOT NULL,
  previous_id uuid,
  assignee_id uuid NOT NULL,
  author_id uuid NOT NULL,
  due_date date NOT NULL,
  state text NOT NULL CHECK (state IN ('open','done','cancelled')),
  ciphertext bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (clinic_id,id),
  UNIQUE (clinic_id,patient_id,task_id,id),
  UNIQUE (clinic_id,previous_id),
  CHECK ((previous_id IS NULL AND task_id=id AND state='open') OR
         (previous_id IS NOT NULL AND previous_id<>id AND task_id<>id)),
  FOREIGN KEY (clinic_id,patient_id,task_id,previous_id)
    REFERENCES clinic_follow_ups(clinic_id,patient_id,task_id,id),
  FOREIGN KEY (clinic_id,patient_id) REFERENCES clinic_entries(clinic_id,id),
  FOREIGN KEY (clinic_id,author_id) REFERENCES clinic_staff(clinic_id,id),
  FOREIGN KEY (clinic_id,assignee_id) REFERENCES clinic_staff(clinic_id,id)
);
CREATE INDEX clinic_follow_up_queue ON clinic_follow_ups(clinic_id,due_date,id);
CREATE INDEX clinic_follow_up_history ON clinic_follow_ups(clinic_id,patient_id,task_id,created_at DESC);
CREATE TRIGGER follow_up_integrity BEFORE UPDATE OR DELETE ON clinic_follow_ups
  FOR EACH ROW EXECUTE FUNCTION healthly_guard_restricted_note();
