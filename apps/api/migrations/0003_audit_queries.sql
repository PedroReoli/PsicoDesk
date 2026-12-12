ALTER TABLE audit_events ADD COLUMN request_id uuid;

CREATE INDEX audit_events_clinic_cursor_idx ON audit_events(clinic_id, id DESC);
CREATE INDEX audit_events_clinic_result_cursor_idx ON audit_events(clinic_id, result, id DESC);
