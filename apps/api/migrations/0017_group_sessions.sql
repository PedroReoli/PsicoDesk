CREATE TABLE clinic_group_sessions (
 clinic_id uuid NOT NULL,
 id uuid NOT NULL,
 author_id uuid NOT NULL,
 ciphertext bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (clinic_id,id),
 FOREIGN KEY(clinic_id,author_id) REFERENCES clinic_staff(clinic_id,id)
);
CREATE INDEX clinic_group_author ON clinic_group_sessions(clinic_id,author_id,created_at DESC,id DESC);
CREATE TRIGGER group_sessions_immutable BEFORE UPDATE OR DELETE ON clinic_group_sessions
 FOR EACH ROW EXECUTE FUNCTION healthly_guard_restricted_note();
