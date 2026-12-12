ALTER TABLE sync_config ADD COLUMN recipient_user_id TEXT;
ALTER TABLE sync_config ADD COLUMN recipient_scope TEXT;

CREATE TABLE sync_pairing_keys (
    target_device_id TEXT PRIMARY KEY,
    key_id TEXT NOT NULL UNIQUE,
    key_digest TEXT NOT NULL UNIQUE
);

-- Os lotes de versões anteriores foram montados antes da autorização por destinatário.
UPDATE sync_config SET enabled=0;
DELETE FROM sync_outbox;
UPDATE sync_queue SET status='pending', next_attempt_at=NULL WHERE status='sending';

CREATE VIEW sync_projection_source AS
SELECT 'patient' AS entity_type, id AS entity_id, id AS patient_id,
       NULL AS professional_id, version AS revision,
       json_object('id',id,'fullName',full_name,'socialName',social_name,'status',status) AS payload_json,
       created_at
  FROM patients
UNION ALL
SELECT 'appointment', id, patient_id, professional_id, version,
       json_object('id',id,'patientId',patient_id,'professionalId',professional_id,
                   'startsAt',starts_at,'endsAt',ends_at,'status',status,'kind',kind), created_at
  FROM appointments
UNION ALL
SELECT 'clinicalRecord', id, patient_id, NULL, 1,
       json_object('id',id,'patientId',patient_id,'authorId',author_id,'bodyCiphertext',body_ciphertext,
                   'amendmentOf',amendment_of,'createdAt',created_at), created_at
  FROM clinical_records
UNION ALL
SELECT 'charge', id, patient_id, NULL, 1,
       json_object('id',id,'patientId',patient_id,'amountMinor',amount_minor,
                   'dueDate',due_date,'status',status), created_at
  FROM charges
UNION ALL
SELECT 'payment', p.id, c.patient_id, NULL, 1,
       json_object('id',p.id,'chargeId',p.charge_id,'amountMinor',p.amount_minor,
                   'method',p.method,'paidAt',p.paid_at), p.created_at
  FROM payments p JOIN charges c ON c.id=p.charge_id
UNION ALL
SELECT 'document', id, patient_id, NULL, template_version,
       json_object('id',id,'patientId',patient_id,'documentType',document_type,'createdAt',created_at), created_at
  FROM documents;

INSERT INTO schema_migrations(version, applied_at)
VALUES (5, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
