-- Earlier provisioning could include audit:read on every device. Preserve operational scopes.
UPDATE devices
   SET scopes = array_remove(scopes, 'audit:read')
 WHERE 'audit:read' = ANY(scopes) AND cardinality(scopes) > 1;

UPDATE device_enrollments
   SET scopes = array_remove(scopes, 'audit:read')
 WHERE 'audit:read' = ANY(scopes) AND cardinality(scopes) > 1;

-- Preserve clinic ownership when a device without other references is deleted.
ALTER TABLE audit_events DROP CONSTRAINT audit_events_clinic_id_device_id_fkey;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_clinic_id_device_id_fkey
  FOREIGN KEY (clinic_id, device_id) REFERENCES devices(clinic_id, id) ON DELETE SET NULL (device_id);
