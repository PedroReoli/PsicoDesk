-- Removing access must invalidate the pairing even if the previous scope is later restored.
CREATE TABLE IF NOT EXISTS retired_sync_pairs (
 target TEXT PRIMARY KEY,
 fingerprint TEXT NOT NULL,
 key_id TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS retire_sync_pair
AFTER UPDATE OF recipient_scope ON sync_config
WHEN OLD.recipient_scope IS NOT NULL AND NEW.recipient_scope IS NULL
BEGIN
 INSERT OR IGNORE INTO retired_sync_pairs(target,fingerprint,key_id)
 VALUES(OLD.target_device_id,OLD.peer_signing_key_fingerprint,OLD.key_id);
 DELETE FROM sync_outbox;
 UPDATE sync_queue SET status='pending',next_attempt_at=NULL WHERE status='sending';
 INSERT INTO audit_events(id,action,entity_type,result,metadata_json,created_at)
 VALUES(lower(hex(randomblob(16))),'sync.pairing.retired','sync','success','{}',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;

CREATE TRIGGER IF NOT EXISTS revoke_removed_clinical_link
AFTER DELETE ON patient_professionals WHEN OLD.scope='clinical'
BEGIN
 UPDATE sync_config SET enabled=0,recipient_scope=NULL
 WHERE recipient_user_id=OLD.professional_id AND recipient_scope IS NOT NULL;
END;

CREATE TRIGGER IF NOT EXISTS revoke_replaced_clinical_link
AFTER UPDATE OF scope,professional_id,patient_id ON patient_professionals
WHEN OLD.scope='clinical' AND (OLD.scope<>NEW.scope OR OLD.professional_id<>NEW.professional_id OR OLD.patient_id<>NEW.patient_id)
BEGIN
 UPDATE sync_config SET enabled=0,recipient_scope=NULL
 WHERE recipient_user_id=OLD.professional_id AND recipient_scope IS NOT NULL;
END;

CREATE TRIGGER IF NOT EXISTS revoke_inactive_recipient
AFTER UPDATE OF status,role ON users WHEN NEW.status<>'active' OR NEW.role<>OLD.role
BEGIN
 UPDATE sync_config SET enabled=0,recipient_scope=NULL
 WHERE recipient_user_id=OLD.id AND recipient_scope IS NOT NULL;
END;
