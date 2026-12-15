CREATE TABLE clinic_group_amendments (
 clinic_id uuid NOT NULL,
 id uuid NOT NULL,
 session_id uuid NOT NULL,
 version integer NOT NULL CHECK(version > 0),
 ciphertext bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(clinic_id,id),
 UNIQUE(clinic_id,session_id,version),
 FOREIGN KEY(clinic_id,session_id) REFERENCES clinic_group_sessions(clinic_id,id)
);
CREATE TRIGGER group_amendments_immutable BEFORE UPDATE OR DELETE ON clinic_group_amendments
 FOR EACH ROW EXECUTE FUNCTION healthly_guard_restricted_note();
