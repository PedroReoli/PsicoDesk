CREATE TABLE clinic_patient_access (
 clinic_id uuid NOT NULL, patient_id uuid NOT NULL,
 account uuid NOT NULL UNIQUE, activation_hash text, activation_until timestamptz,
 password_hash text, session_hash text UNIQUE, session_until timestamptz,
 PRIMARY KEY (clinic_id,patient_id),
 FOREIGN KEY (clinic_id,patient_id) REFERENCES clinic_entries(clinic_id,id)
);
CREATE TABLE clinic_patient_messages (
 clinic_id uuid NOT NULL, patient_id uuid NOT NULL, id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 ciphertext bytea NOT NULL, staff_id uuid,
 PRIMARY KEY (clinic_id,id),
 FOREIGN KEY (clinic_id,patient_id) REFERENCES clinic_entries(clinic_id,id),
 FOREIGN KEY (clinic_id,staff_id) REFERENCES clinic_staff(clinic_id,id)
);
CREATE INDEX patient_messages_history ON clinic_patient_messages(clinic_id,patient_id,created_at DESC);
CREATE TRIGGER patient_message_integrity BEFORE UPDATE OR DELETE ON clinic_patient_messages
 FOR EACH ROW EXECUTE FUNCTION healthly_guard_restricted_note();
CREATE TABLE clinic_signed_reports (
 clinic_id uuid NOT NULL, patient_id uuid NOT NULL, report_id uuid NOT NULL, author_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 ciphertext bytea NOT NULL, withdrawn_at timestamptz,
 PRIMARY KEY (clinic_id,report_id),
 FOREIGN KEY (clinic_id,author_id,patient_id,report_id) REFERENCES clinic_care_reports(clinic_id,author_id,patient_id,id),
 FOREIGN KEY (clinic_id,patient_id) REFERENCES clinic_entries(clinic_id,id),
 FOREIGN KEY (clinic_id,author_id) REFERENCES clinic_staff(clinic_id,id)
);
