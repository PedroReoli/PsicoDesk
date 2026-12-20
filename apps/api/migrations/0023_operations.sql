ALTER TABLE clinic_sessions ADD COLUMN public_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
CREATE TABLE clinic_operations (
 clinic_id uuid NOT NULL REFERENCES clinics(id), id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
 category text NOT NULL, patient_id uuid, staff_id uuid, ciphertext bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(clinic_id,id,version),
 FOREIGN KEY(clinic_id,patient_id) REFERENCES clinic_entries(clinic_id,id),
 FOREIGN KEY(clinic_id,staff_id) REFERENCES clinic_staff(clinic_id,id)
);
CREATE INDEX operations_scope ON clinic_operations(clinic_id,category,patient_id,id,version DESC);
CREATE TRIGGER operations_guard BEFORE UPDATE OR DELETE ON clinic_operations
 FOR EACH ROW EXECUTE FUNCTION healthly_guard_restricted_note();
