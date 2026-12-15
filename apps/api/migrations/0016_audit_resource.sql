CREATE INDEX audit_events_clinic_resource_cursor_idx
  ON audit_events (clinic_id, resource_id, id DESC)
  WHERE action LIKE 'clinic.%' AND resource_id IS NOT NULL;
