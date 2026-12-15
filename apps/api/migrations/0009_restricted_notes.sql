-- Separate storage keeps author-only material out of general listings, exports and reports.
CREATE TABLE clinic_restricted_notes (
  clinic_id uuid NOT NULL,
  author_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  id uuid NOT NULL,
  amendment_of uuid,
  ciphertext bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_id,author_id,patient_id,id),
  FOREIGN KEY (clinic_id,author_id) REFERENCES clinic_staff(clinic_id,id),
  FOREIGN KEY (clinic_id,patient_id) REFERENCES clinic_entries(clinic_id,id),
  FOREIGN KEY (clinic_id,author_id,patient_id,amendment_of)
    REFERENCES clinic_restricted_notes(clinic_id,author_id,patient_id,id),
  CHECK (amendment_of IS DISTINCT FROM id)
);
CREATE INDEX clinic_restricted_notes_history
  ON clinic_restricted_notes(clinic_id,author_id,patient_id,created_at DESC,id DESC);
CREATE FUNCTION healthly_guard_restricted_note() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Append-only note' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER restricted_note_integrity BEFORE UPDATE OR DELETE ON clinic_restricted_notes
  FOR EACH ROW EXECUTE FUNCTION healthly_guard_restricted_note();
