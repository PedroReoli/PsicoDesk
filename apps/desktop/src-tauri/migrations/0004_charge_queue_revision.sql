DROP TRIGGER IF EXISTS sync_charges_update;

CREATE TRIGGER sync_charges_update
AFTER UPDATE ON charges
WHEN (SELECT applying_remote FROM sync_runtime_flags WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_queue(id, entity_type, entity_id, revision, operation, payload_json, created_at, updated_at)
  VALUES (lower(hex(randomblob(16))), 'charge', NEW.id, 1, 'upsert',
    json_object('id',NEW.id,'patientId',NEW.patient_id,'description',NEW.description,'amountMinor',NEW.amount_minor,'dueDate',NEW.due_date,'status',NEW.status,'createdBy',NEW.created_by,'createdAt',NEW.created_at,'updatedAt',NEW.updated_at),
    strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET
    revision=sync_queue.revision+1,payload_json=excluded.payload_json,status='pending',
    attempts=0,next_attempt_at=NULL,updated_at=excluded.updated_at;
END;

UPDATE sync_queue
SET revision=revision+1, status='pending', attempts=0, next_attempt_at=NULL
WHERE entity_type='charge';

INSERT INTO schema_migrations(version, applied_at)
VALUES (4, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
