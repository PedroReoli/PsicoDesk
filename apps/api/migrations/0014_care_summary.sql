CREATE TABLE clinic_care_summary (
 clinic_id uuid NOT NULL,
 patient_id uuid NOT NULL,
 author_id uuid NOT NULL,
 id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('allergies','medications')),
 previous_id uuid,
 version integer NOT NULL CHECK(version>0),
 ciphertext bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(clinic_id,id),
 UNIQUE(clinic_id,patient_id,kind,id),
 UNIQUE(clinic_id,patient_id,kind,version),
 UNIQUE(clinic_id,previous_id),
 CHECK ((version>1 AND previous_id IS NOT NULL AND id<>previous_id) OR (version=1 AND previous_id IS NULL)),
 FOREIGN KEY(clinic_id,patient_id,kind,previous_id) REFERENCES clinic_care_summary(clinic_id,patient_id,kind,id),
 FOREIGN KEY(clinic_id,patient_id) REFERENCES clinic_entries(clinic_id,id),
 FOREIGN KEY(clinic_id,author_id) REFERENCES clinic_staff(clinic_id,id)
);
CREATE TRIGGER care_summary_integrity BEFORE UPDATE OR DELETE ON clinic_care_summary
 FOR EACH ROW EXECUTE FUNCTION healthly_guard_restricted_note();
