CREATE INDEX audit_events_patient_keys_idx ON audit_events
 USING gin ((metadata->'patientKeys')) WHERE action LIKE 'clinic.%';
