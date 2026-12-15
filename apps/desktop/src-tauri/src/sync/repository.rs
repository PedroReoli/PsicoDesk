use std::path::PathBuf;

use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde_json::Value;
use uuid::Uuid;
use zeroize::Zeroizing;

use crate::state::AppState;

use super::{
    models::{BatchEnvelope, QueueItem, SyncConfig, TransferItem},
    projection, SyncError,
};

#[derive(Clone)]
pub struct DbContext {
    path: PathBuf,
    key: Zeroizing<Vec<u8>>,
}

impl DbContext {
    pub fn from_state(state: &AppState) -> Self {
        Self {
            path: state.data_dir.join("psicodesk.db"),
            key: Zeroizing::new(state.database_key.as_slice().to_vec()),
        }
    }

    pub fn open(&self) -> Result<Connection, SyncError> {
        let connection = Connection::open(&self.path)?;
        let key_literal = format!("x'{}'", hex::encode(self.key.as_slice()));
        connection.pragma_update(None, "key", key_literal)?;
        connection.pragma_update(None, "cipher_memory_security", "ON")?;
        connection.pragma_update(None, "foreign_keys", "ON")?;
        connection.pragma_update(None, "journal_mode", "WAL")?;
        connection.pragma_update(None, "synchronous", "FULL")?;
        Ok(connection)
    }
}

pub fn initialize_schema(state: &AppState) -> Result<(), SyncError> {
    let database = state
        .database
        .lock()
        .map_err(|_| SyncError::State("database lock poisoned".into()))?;
    initialize_connection(&database.connection)
}

pub fn initialize_connection(connection: &Connection) -> Result<(), SyncError> {
    connection.execute_batch(include_str!("../../migrations/0006_restricted_notes.sql"))?;
    connection.execute_batch(include_str!("../../migrations/0007_care_reports.sql"))?;
    connection.execute_batch(include_str!("../../migrations/0008_follow_ups.sql"))?;
    connection.execute_batch(include_str!("../../migrations/0009_observations.sql"))?;
    connection.execute_batch(include_str!("../../migrations/0010_care_summary.sql"))?;
    connection.execute_batch(include_str!("../../migrations/0012_consents.sql"))?;
    connection.execute_batch(include_str!("../../migrations/0013_group_sessions.sql"))?;
    connection.execute_batch(include_str!("../../migrations/0014_group_amendments.sql"))?;
    connection.execute_batch(include_str!("../../migrations/0015_local_roles.sql"))?;
    connection.execute_batch(include_str!("../../migrations/0002_sync.sql"))?;
    ensure_config_column(connection, "target_device_id", "TEXT NOT NULL DEFAULT ''")?;
    ensure_config_column(connection, "key_id", "TEXT NOT NULL DEFAULT ''")?;
    connection.execute_batch(
        "CREATE TABLE IF NOT EXISTS sync_outbox(id INTEGER PRIMARY KEY CHECK(id=1), batch_id TEXT NOT NULL UNIQUE, envelope_json TEXT NOT NULL, queue_ids_json TEXT NOT NULL, created_at TEXT NOT NULL);",
    )?;
    ensure_config_column(
        connection,
        "peer_signing_public_key",
        "TEXT NOT NULL DEFAULT ''",
    )?;
    ensure_config_column(
        connection,
        "peer_signing_key_fingerprint",
        "TEXT NOT NULL DEFAULT ''",
    )?;
    let transaction = connection.unchecked_transaction()?;
    for (version, migration) in [
        (
            4,
            include_str!("../../migrations/0004_charge_queue_revision.sql"),
        ),
        (5, include_str!("../../migrations/0005_sync_recipient.sql")),
    ] {
        let current: bool = transaction.query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version=?1)",
            [version],
            |row| row.get(0),
        )?;
        if !current {
            transaction.execute_batch(migration)?;
        }
    }
    transaction.execute_batch(include_str!("../../migrations/0011_sync_revocation.sql"))?;
    transaction.commit()?;
    Ok(())
}

fn ensure_config_column(
    connection: &Connection,
    name: &str,
    declaration: &str,
) -> Result<(), SyncError> {
    let mut statement = connection.prepare("PRAGMA table_info(sync_config)")?;
    let names = statement
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !names.iter().any(|value| value == name) {
        connection.execute_batch(&format!(
            "ALTER TABLE sync_config ADD COLUMN {name} {declaration}"
        ))?;
    }
    Ok(())
}

pub fn get_config(connection: &Connection) -> Result<Option<SyncConfig>, SyncError> {
    connection
        .query_row(
            "SELECT endpoint, clinic_id, device_id, target_device_id, peer_signing_public_key, peer_signing_key_fingerprint, key_id, enabled, recipient_user_id FROM sync_config WHERE id = 1",
            [],
            |row| {
                Ok(SyncConfig {
                    endpoint: row.get(0)?,
                    clinic_id: row.get(1)?,
                    device_id: row.get(2)?,
                    target_device_id: row.get(3)?,
                    peer_signing_public_key: row.get(4)?,
                    peer_signing_key_fingerprint: row.get(5)?,
                    key_id: row.get(6)?,
                    enabled: row.get::<_, i64>(7)? == 1,
                    recipient_user_id: row.get(8)?,
                })
            },
        )
        .optional()
        .map_err(Into::into)
}

pub fn save_config(connection: &Connection, config: &SyncConfig) -> Result<(), SyncError> {
    let transaction = connection.unchecked_transaction()?;
    if config.recipient_user_id.is_some() {
        let retired:bool=transaction.query_row("SELECT EXISTS(SELECT 1 FROM retired_sync_pairs WHERE target=?1 OR fingerprint=?2 OR key_id=?3)",params![config.target_device_id,config.peer_signing_key_fingerprint,config.key_id],|r|r.get(0))?;
        if retired {
            return Err(SyncError::InvalidConfig("Pareamento revogado. Use um novo dispositivo, uma nova identidade pública e uma nova chave.".into()));
        }
    }
    let previous = get_config(&transaction)?;
    let saved_scope: Option<String> = transaction
        .query_row(
            "SELECT recipient_scope FROM sync_config WHERE id=1",
            [],
            |row| row.get(0),
        )
        .optional()?
        .flatten();
    let scope = config
        .recipient_user_id
        .as_deref()
        .map(|id| projection::recipient_scope(&transaction, id).map(|(_, scope)| scope))
        .transpose()?;
    if config.enabled && scope.is_none() {
        return Err(SyncError::InvalidConfig(
            "Selecione o usuário local do celular.".into(),
        ));
    }
    let changed = previous.as_ref().map_or(true, |previous| {
        previous.recipient_user_id != config.recipient_user_id
            || previous.target_device_id != config.target_device_id
            || previous.peer_signing_key_fingerprint != config.peer_signing_key_fingerprint
            || previous.key_id != config.key_id
            || previous.clinic_id != config.clinic_id
            || previous.device_id != config.device_id
            || previous.endpoint != config.endpoint
            || saved_scope != scope
    });
    if changed
        && scope.is_some()
        && previous.as_ref().is_some_and(|previous| {
            previous.target_device_id == config.target_device_id
                || previous.peer_signing_key_fingerprint == config.peer_signing_key_fingerprint
                || previous.key_id == config.key_id
        })
    {
        return Err(SyncError::InvalidConfig("Use um novo dispositivo, uma nova identidade pública e uma nova chave de sincronização.".into()));
    }
    transaction.execute(
        "INSERT INTO sync_config(id, endpoint, clinic_id, device_id, trusted_server_public_key, enabled, updated_at, target_device_id, peer_signing_public_key, peer_signing_key_fingerprint, key_id, recipient_user_id, recipient_scope)
         VALUES (1, ?1, ?2, ?3, '', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(id) DO UPDATE SET endpoint=excluded.endpoint, clinic_id=excluded.clinic_id,
         device_id=excluded.device_id, enabled=excluded.enabled, updated_at=excluded.updated_at,
         target_device_id=excluded.target_device_id, peer_signing_public_key=excluded.peer_signing_public_key,
         peer_signing_key_fingerprint=excluded.peer_signing_key_fingerprint, key_id=excluded.key_id,
         recipient_user_id=excluded.recipient_user_id, recipient_scope=excluded.recipient_scope",
        params![
            config.endpoint,
            config.clinic_id,
            config.device_id,
            i64::from(config.enabled),
            Utc::now().to_rfc3339(),
            config.target_device_id,
            config.peer_signing_public_key,
            config.peer_signing_key_fingerprint,
            config.key_id,
            config.recipient_user_id,
            scope,
        ],
    )?;
    if changed {
        transaction.execute_batch(
            "DELETE FROM sync_outbox;
             DELETE FROM sync_cursors;
             UPDATE sync_queue SET status='pending', attempts=0, next_attempt_at=NULL;
             INSERT OR IGNORE INTO sync_queue(id,entity_type,entity_id,revision,operation,payload_json,created_at,updated_at)
             SELECT lower(hex(randomblob(16))),entity_type,entity_id,revision,'upsert',payload_json,created_at,created_at
             FROM sync_projection_source;",
        )?;
    }
    transaction.commit()?;
    Ok(())
}

fn save_outbox(
    connection: &Connection,
    envelope: &BatchEnvelope,
    queue_ids: &[String],
) -> Result<(), SyncError> {
    connection.execute("INSERT OR REPLACE INTO sync_outbox(id,batch_id,envelope_json,queue_ids_json,created_at) VALUES(1,?1,?2,?3,?4)", params![envelope.batch_id, serde_json::to_string(envelope)?, serde_json::to_string(queue_ids)?, Utc::now().to_rfc3339()])?;
    Ok(())
}

fn load_outbox(connection: &Connection) -> Result<Option<(BatchEnvelope, Vec<String>)>, SyncError> {
    let row: Option<(String, String)> = connection
        .query_row(
            "SELECT envelope_json,queue_ids_json FROM sync_outbox WHERE id=1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    row.map(|(envelope, ids)| {
        Ok((
            serde_json::from_str(&envelope)?,
            serde_json::from_str(&ids)?,
        ))
    })
    .transpose()
}

pub fn prepare_outbox(
    connection: &mut Connection,
    config: &SyncConfig,
    build: impl FnOnce(&[QueueItem]) -> Result<BatchEnvelope, SyncError>,
) -> Result<Option<(BatchEnvelope, Vec<String>)>, SyncError> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let role = projection::require_recipient(&transaction, config)?;
    let user_id = config.recipient_user_id.as_deref().unwrap_or_default();
    if let Some((envelope, ids)) = load_outbox(&transaction)? {
        let current_peer = envelope.origin_device_id == config.device_id
            && envelope.target_device_id == config.target_device_id
            && envelope.encryption.key_id == config.key_id;
        let active = DateTime::parse_from_rfc3339(&envelope.expires_at)
            .is_ok_and(|expiry| expiry.with_timezone(&Utc) > Utc::now());
        if !current_peer {
            return Err(SyncError::InvalidConfig(
                "Há um lote pendente do pareamento anterior. Restaure o pareamento antes de enviar.".into(),
            ));
        }
        let mut permitted = transaction.prepare(&format!(
            "SELECT EXISTS(SELECT 1 FROM sync_queue q JOIN sync_projection_source s USING(entity_type,entity_id)
             WHERE q.id=?3 AND {})", projection::ALLOWED,
        ))?;
        let mut ids_allowed = true;
        for id in &ids {
            ids_allowed &=
                permitted.query_row(params![role, user_id, id], |row| row.get::<_, bool>(0))?;
        }
        drop(permitted);
        if active && ids_allowed {
            transaction.commit()?;
            return Ok(Some((envelope, ids)));
        }
        transaction.execute("DELETE FROM sync_outbox WHERE id=1", [])?;
    }
    // Recupera filas de versões que persistiam o status antes de gravar o lote.
    transaction.execute(
        "UPDATE sync_queue SET status='pending', next_attempt_at=NULL WHERE status='sending'",
        [],
    )?;
    let queue = load_pending(&transaction, &role, user_id, 100)?;
    let outbox = if queue.is_empty() {
        None
    } else {
        let envelope = build(&queue)?;
        let ids: Vec<_> = queue.into_iter().map(|item| item.queue_id).collect();
        mark_sending(&transaction, &ids)?;
        save_outbox(&transaction, &envelope, &ids)?;
        Some((envelope, ids))
    };
    transaction.commit()?;
    Ok(outbox)
}

pub fn complete_outbox(
    connection: &mut Connection,
    batch_id: &str,
    ids: &[String],
    cursor: &str,
) -> Result<(), SyncError> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let removed = transaction.execute(
        "DELETE FROM sync_outbox WHERE id=1 AND batch_id=?1",
        [batch_id],
    )?;
    if removed != 0 {
        mark_sent(&transaction, ids, cursor)?;
    }
    transaction.commit()?;
    Ok(())
}

pub fn pending_count(connection: &Connection, config: &SyncConfig) -> Result<u64, SyncError> {
    let role = projection::require_recipient(connection, config)?;
    let count: i64 = connection.query_row(
        &format!("SELECT COUNT(*) FROM sync_queue q JOIN sync_projection_source s USING(entity_type,entity_id)
                  WHERE q.status IN ('pending', 'failed', 'sending') AND {}", projection::ALLOWED),
        params![role, config.recipient_user_id],
        |row| row.get(0),
    )?;
    Ok(count.max(0) as u64)
}

pub fn conflict_count(connection: &Connection) -> Result<u64, SyncError> {
    let count: i64 = connection.query_row(
        "SELECT COUNT(*) FROM sync_conflicts WHERE status = 'pending'",
        [],
        |row| row.get(0),
    )?;
    Ok(count.max(0) as u64)
}

fn load_pending(
    connection: &Connection,
    role: &str,
    user_id: &str,
    limit: usize,
) -> Result<Vec<QueueItem>, SyncError> {
    let mut statement = connection.prepare(&format!(
        "SELECT q.id, q.entity_type, q.entity_id, q.revision, q.operation, s.payload_json
         FROM sync_queue q JOIN sync_projection_source s USING(entity_type,entity_id)
         WHERE q.status IN ('pending', 'failed') AND
           (q.next_attempt_at IS NULL OR q.next_attempt_at <= ?3) AND {}
         ORDER BY q.created_at ASC, q.id ASC LIMIT ?4",
        projection::ALLOWED,
    ))?;
    let rows = statement.query_map(
        params![role, user_id, Utc::now().to_rfc3339(), limit as i64],
        |row| {
            let payload: String = row.get(5)?;
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
                payload,
            ))
        },
    )?;
    rows.map(|row| {
        let (queue_id, entity_type, entity_id, revision, operation, payload) = row?;
        Ok(QueueItem {
            queue_id,
            entity_type,
            entity_id,
            revision,
            operation,
            payload: serde_json::from_str(&payload)?,
        })
    })
    .collect()
}

fn mark_sending(connection: &Connection, ids: &[String]) -> Result<(), SyncError> {
    for id in ids {
        connection.execute(
            "UPDATE sync_queue SET status='sending', updated_at=?2 WHERE id=?1",
            params![id, Utc::now().to_rfc3339()],
        )?;
    }
    Ok(())
}

fn mark_sent(connection: &Connection, ids: &[String], cursor: &str) -> Result<(), SyncError> {
    let now = Utc::now().to_rfc3339();
    for id in ids {
        connection.execute(
            "UPDATE sync_queue SET status='sent', updated_at=?2 WHERE id=?1 AND status IN ('sending', 'failed')",
            params![id, now],
        )?;
    }
    set_cursor(connection, "push", cursor)?;
    Ok(())
}

pub fn cursor(connection: &Connection, direction: &str) -> Result<Option<String>, SyncError> {
    connection
        .query_row(
            "SELECT cursor_value FROM sync_cursors WHERE direction=?1",
            [direction],
            |row| row.get(0),
        )
        .optional()
        .map_err(Into::into)
}

fn set_cursor(connection: &Connection, direction: &str, value: &str) -> Result<(), SyncError> {
    connection.execute(
        "INSERT INTO sync_cursors(direction,cursor_value,updated_at) VALUES (?1,?2,?3)
         ON CONFLICT(direction) DO UPDATE SET cursor_value=excluded.cursor_value,updated_at=excluded.updated_at",
        params![direction, value, Utc::now().to_rfc3339()],
    )?;
    Ok(())
}

pub fn advance_pull_cursor(connection: &Connection, value: &str) -> Result<(), SyncError> {
    set_cursor(connection, "pull", value)
}

pub fn batch_seen(connection: &Connection, batch_id: &str) -> Result<bool, SyncError> {
    let count: i64 = connection.query_row(
        "SELECT COUNT(*) FROM sync_seen_batches WHERE batch_id=?1",
        [batch_id],
        |row| row.get(0),
    )?;
    Ok(count > 0)
}

pub fn batch_applied_at(
    connection: &Connection,
    batch_id: &str,
) -> Result<Option<String>, SyncError> {
    connection
        .query_row(
            "SELECT applied_at FROM sync_seen_batches WHERE batch_id=?1",
            [batch_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(Into::into)
}

pub fn apply_batch(
    connection: &mut Connection,
    batch_id: &str,
    content_hash: &str,
    mut items: Vec<TransferItem>,
) -> Result<(), SyncError> {
    if batch_seen(connection, batch_id)? {
        return Ok(());
    }

    items.sort_by_key(|item| entity_order(&item.entity_type));
    let transaction = connection.transaction()?;
    transaction.execute(
        "UPDATE sync_runtime_flags SET applying_remote=1 WHERE id=1",
        [],
    )?;

    for item in &items {
        transaction.execute(
            "INSERT INTO sync_staging(id,batch_id,entity_type,entity_id,revision,operation,payload_json,staged_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
            params![
                Uuid::new_v4().to_string(),
                batch_id,
                item.entity_type,
                item.entity_id,
                item.revision,
                item.operation,
                item.payload.to_string(),
                Utc::now().to_rfc3339()
            ],
        )?;
        apply_item(&transaction, batch_id, item)?;
    }

    transaction.execute("DELETE FROM sync_staging WHERE batch_id=?1", [batch_id])?;
    transaction.execute(
        "INSERT INTO sync_seen_batches(batch_id,content_hash,applied_at) VALUES (?1,?2,?3)",
        params![batch_id, content_hash, Utc::now().to_rfc3339()],
    )?;
    transaction.execute(
        "UPDATE sync_runtime_flags SET applying_remote=0 WHERE id=1",
        [],
    )?;
    transaction.execute(
        "INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,result,metadata_json,created_at)
         VALUES (?1,NULL,'sync.batch_applied','sync_batch',?2,'success',?3,?4)",
        params![
            Uuid::new_v4().to_string(),
            batch_id,
            serde_json::json!({"items": items.len()}).to_string(),
            Utc::now().to_rfc3339()
        ],
    )?;
    transaction.commit()?;
    Ok(())
}

fn entity_order(entity_type: &str) -> u8 {
    match entity_type {
        "patient" => 0,
        "appointment" => 1,
        "clinicalRecord" | "charge" | "document" => 2,
        "payment" => 3,
        _ => 9,
    }
}

fn apply_item(
    transaction: &Transaction<'_>,
    batch_id: &str,
    item: &TransferItem,
) -> Result<(), SyncError> {
    if item.operation == "delete" {
        return record_conflict(
            transaction,
            batch_id,
            item,
            None,
            "deletion_requires_review",
        );
    }
    match item.entity_type.as_str() {
        "patient" => apply_patient(transaction, batch_id, item),
        "appointment" => apply_appointment(transaction, batch_id, item),
        "clinicalRecord" => apply_clinical_record(transaction, batch_id, item),
        "charge" => apply_charge(transaction, batch_id, item),
        "payment" => apply_payment(transaction, batch_id, item),
        "document" => apply_document(transaction, batch_id, item),
        _ => record_conflict(transaction, batch_id, item, None, "unsupported_entity_type"),
    }
}

fn apply_patient(
    tx: &Transaction<'_>,
    batch_id: &str,
    item: &TransferItem,
) -> Result<(), SyncError> {
    let local: Option<i64> = tx
        .query_row(
            "SELECT version FROM patients WHERE id=?1",
            [&item.entity_id],
            |row| row.get(0),
        )
        .optional()?;
    if local.is_some_and(|version| version >= item.revision) {
        return record_conflict(tx, batch_id, item, local, "concurrent_or_stale_revision");
    }
    tx.execute(
        "INSERT INTO patients(id,full_name,social_name,birth_date,cpf_ciphertext,email_ciphertext,phone_ciphertext,guardian_name,guardian_phone_ciphertext,notes_ciphertext,status,created_at,updated_at,version)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)
         ON CONFLICT(id) DO UPDATE SET full_name=excluded.full_name,social_name=excluded.social_name,birth_date=excluded.birth_date,cpf_ciphertext=excluded.cpf_ciphertext,email_ciphertext=excluded.email_ciphertext,phone_ciphertext=excluded.phone_ciphertext,guardian_name=excluded.guardian_name,guardian_phone_ciphertext=excluded.guardian_phone_ciphertext,notes_ciphertext=excluded.notes_ciphertext,status=excluded.status,updated_at=excluded.updated_at,version=excluded.version",
        params![
            item.entity_id,
            required_str(&item.payload, "fullName")?,
            optional_str(&item.payload, "socialName"),
            optional_str(&item.payload, "birthDate"),
            optional_str(&item.payload, "cpfCiphertext"),
            optional_str(&item.payload, "emailCiphertext"),
            optional_str(&item.payload, "phoneCiphertext"),
            optional_str(&item.payload, "guardianName"),
            optional_str(&item.payload, "guardianPhoneCiphertext"),
            optional_str(&item.payload, "notesCiphertext"),
            required_str(&item.payload, "status")?,
            required_str(&item.payload, "createdAt")?,
            required_str(&item.payload, "updatedAt")?,
            item.revision
        ],
    )?;
    Ok(())
}

fn apply_appointment(
    tx: &Transaction<'_>,
    batch_id: &str,
    item: &TransferItem,
) -> Result<(), SyncError> {
    let local: Option<i64> = tx
        .query_row(
            "SELECT version FROM appointments WHERE id=?1",
            [&item.entity_id],
            |row| row.get(0),
        )
        .optional()?;
    if local.is_some_and(|version| version >= item.revision) {
        return record_conflict(tx, batch_id, item, local, "concurrent_or_stale_revision");
    }
    tx.execute(
        "INSERT INTO appointments(id,patient_id,professional_id,starts_at,ends_at,status,kind,recurrence_id,cancellation_reason,created_by,created_at,updated_at,version)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)
         ON CONFLICT(id) DO UPDATE SET starts_at=excluded.starts_at,ends_at=excluded.ends_at,status=excluded.status,kind=excluded.kind,recurrence_id=excluded.recurrence_id,cancellation_reason=excluded.cancellation_reason,updated_at=excluded.updated_at,version=excluded.version",
        params![item.entity_id,required_str(&item.payload,"patientId")?,required_str(&item.payload,"professionalId")?,required_str(&item.payload,"startsAt")?,required_str(&item.payload,"endsAt")?,required_str(&item.payload,"status")?,required_str(&item.payload,"kind")?,optional_str(&item.payload,"recurrenceId"),optional_str(&item.payload,"cancellationReason"),required_str(&item.payload,"createdBy")?,required_str(&item.payload,"createdAt")?,required_str(&item.payload,"updatedAt")?,item.revision],
    )?;
    Ok(())
}

fn apply_clinical_record(
    tx: &Transaction<'_>,
    batch_id: &str,
    item: &TransferItem,
) -> Result<(), SyncError> {
    let local_hash: Option<String> = tx
        .query_row(
            "SELECT content_hash FROM clinical_records WHERE id=?1",
            [&item.entity_id],
            |row| row.get(0),
        )
        .optional()?;
    if let Some(local_hash) = local_hash {
        if local_hash == required_str(&item.payload, "contentHash")? {
            return Ok(());
        }
        return record_conflict(
            tx,
            batch_id,
            item,
            Some(1),
            "immutable_clinical_record_conflict",
        );
    }
    tx.execute(
        "INSERT INTO clinical_records(id,patient_id,author_id,appointment_id,body_ciphertext,amendment_of,content_hash,created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
        params![item.entity_id,required_str(&item.payload,"patientId")?,required_str(&item.payload,"authorId")?,optional_str(&item.payload,"appointmentId"),required_str(&item.payload,"bodyCiphertext")?,optional_str(&item.payload,"amendmentOf"),required_str(&item.payload,"contentHash")?,required_str(&item.payload,"createdAt")?],
    )?;
    Ok(())
}

fn apply_charge(
    tx: &Transaction<'_>,
    batch_id: &str,
    item: &TransferItem,
) -> Result<(), SyncError> {
    if exists(tx, "charges", &item.entity_id)? {
        return record_conflict(tx, batch_id, item, Some(1), "existing_financial_record");
    }
    tx.execute("INSERT INTO charges(id,patient_id,description,amount_minor,due_date,status,created_by,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)", params![item.entity_id,required_str(&item.payload,"patientId")?,required_str(&item.payload,"description")?,required_i64(&item.payload,"amountMinor")?,required_str(&item.payload,"dueDate")?,required_str(&item.payload,"status")?,required_str(&item.payload,"createdBy")?,required_str(&item.payload,"createdAt")?,required_str(&item.payload,"updatedAt")?])?;
    Ok(())
}

fn apply_payment(
    tx: &Transaction<'_>,
    _batch_id: &str,
    item: &TransferItem,
) -> Result<(), SyncError> {
    if exists(tx, "payments", &item.entity_id)? {
        return Ok(());
    }
    tx.execute("INSERT INTO payments(id,charge_id,amount_minor,method,paid_at,created_by,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)", params![item.entity_id,required_str(&item.payload,"chargeId")?,required_i64(&item.payload,"amountMinor")?,required_str(&item.payload,"method")?,required_str(&item.payload,"paidAt")?,required_str(&item.payload,"createdBy")?,required_str(&item.payload,"createdAt")?])?;
    Ok(())
}

fn apply_document(
    tx: &Transaction<'_>,
    batch_id: &str,
    item: &TransferItem,
) -> Result<(), SyncError> {
    if exists(tx, "documents", &item.entity_id)? {
        return record_conflict(
            tx,
            batch_id,
            item,
            Some(item.revision),
            "existing_document_record",
        );
    }
    tx.execute("INSERT INTO documents(id,patient_id,title,document_type,template_version,encrypted_path,checksum,created_by,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)", params![item.entity_id,optional_str(&item.payload,"patientId"),required_str(&item.payload,"title")?,required_str(&item.payload,"documentType")?,item.revision,required_str(&item.payload,"encryptedPath")?,required_str(&item.payload,"checksum")?,required_str(&item.payload,"createdBy")?,required_str(&item.payload,"createdAt")?])?;
    Ok(())
}

fn exists(tx: &Transaction<'_>, table: &str, id: &str) -> Result<bool, SyncError> {
    let sql = match table {
        "charges" => "SELECT COUNT(*) FROM charges WHERE id=?1",
        "payments" => "SELECT COUNT(*) FROM payments WHERE id=?1",
        "documents" => "SELECT COUNT(*) FROM documents WHERE id=?1",
        _ => return Err(SyncError::State("unsupported existence check".into())),
    };
    let count: i64 = tx.query_row(sql, [id], |row| row.get(0))?;
    Ok(count > 0)
}

fn record_conflict(
    tx: &Transaction<'_>,
    batch_id: &str,
    item: &TransferItem,
    local_revision: Option<i64>,
    reason: &str,
) -> Result<(), SyncError> {
    tx.execute(
        "INSERT INTO sync_conflicts(id,batch_id,entity_type,entity_id,local_revision,remote_revision,reason,remote_payload_json,created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
        params![Uuid::new_v4().to_string(),batch_id,item.entity_type,item.entity_id,local_revision,item.revision,reason,item.payload.to_string(),Utc::now().to_rfc3339()],
    )?;
    Ok(())
}

fn required_str<'a>(payload: &'a Value, key: &str) -> Result<&'a str, SyncError> {
    payload
        .get(key)
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| SyncError::InvalidBatch(format!("campo obrigatório ausente: {key}")))
}

fn optional_str<'a>(payload: &'a Value, key: &str) -> Option<&'a str> {
    payload.get(key).and_then(Value::as_str)
}

fn required_i64(payload: &Value, key: &str) -> Result<i64, SyncError> {
    payload
        .get(key)
        .and_then(Value::as_i64)
        .ok_or_else(|| SyncError::InvalidBatch(format!("campo numérico ausente: {key}")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn database() -> Connection {
        let connection = Connection::open_in_memory().expect("database");
        connection
            .execute_batch(include_str!("../../migrations/0001_initial.sql"))
            .expect("initial");
        connection
            .execute_batch(include_str!("../../migrations/0002_sync.sql"))
            .expect("sync");
        connection
    }

    #[test]
    fn migration_builds_persistent_queue_and_conflict_tables() {
        let connection = database();
        let count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('sync_queue','sync_conflicts','sync_staging')",
                [],
                |row| row.get(0),
            )
            .expect("tables");
        assert_eq!(count, 3);

        connection.execute("INSERT INTO users(id,display_name,username,password_hash,role,status,created_at,updated_at) VALUES ('u1','Profissional','prof','hash','psychologist','active','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')", []).expect("user");
        connection.execute("INSERT INTO patients(id,full_name,status,created_at,updated_at) VALUES ('p1','Paciente Teste','active','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')", []).expect("patient");
        let queued: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM sync_queue WHERE entity_type='patient' AND entity_id='p1' AND status='pending'",
                [],
                |row| row.get(0),
            )
            .expect("queue");
        assert_eq!(queued, 1);
    }

    #[test]
    fn charge_upgrade_requeues_previously_sent_payments_and_advances_revision() {
        let connection = database();
        connection.execute_batch(
            "INSERT INTO users(id,display_name,username,password_hash,role,status,created_at,updated_at)
             VALUES ('u1','Operador','operador','hash','owner','active','2026-01-01','2026-01-01');
             INSERT INTO patients(id,full_name,status,created_at,updated_at)
             VALUES ('p1','Paciente Teste','active','2026-01-01','2026-01-01');
             INSERT INTO charges(id,patient_id,description,amount_minor,due_date,status,created_by,created_at,updated_at)
             VALUES ('c1','p1','Sessão',10000,'2026-01-01','pending','u1','2026-01-01','2026-01-01');
             UPDATE sync_queue SET status='sent' WHERE entity_id='c1';",
        ).unwrap();

        initialize_connection(&connection).unwrap();
        initialize_connection(&connection).unwrap();
        let charge_state = || {
            connection.query_row(
            "SELECT revision, status, json_extract(payload_json, '$.status') FROM sync_queue WHERE entity_id='c1'",
            [],
            |row| Ok((row.get::<_,i64>(0)?, row.get::<_,String>(1)?, row.get::<_,String>(2)?)),
        ).unwrap()
        };
        assert_eq!(charge_state(), (2, "pending".into(), "pending".into()));
        connection
            .execute("UPDATE charges SET status='paid' WHERE id='c1'", [])
            .unwrap();
        assert_eq!(charge_state(), (3, "pending".into(), "paid".into()));
    }

    #[test]
    fn ack_failure_replays_seen_batch_before_advancing_cursor() {
        let mut connection = database();
        advance_pull_cursor(&connection, "0").expect("initial cursor");
        apply_batch(&mut connection, "batch-1", "hash-1", vec![]).expect("first apply");
        let imported_at = batch_applied_at(&connection, "batch-1")
            .expect("seen")
            .expect("date");
        assert_eq!(
            cursor(&connection, "pull").expect("cursor").as_deref(),
            Some("0")
        );

        apply_batch(&mut connection, "batch-1", "hash-1", vec![]).expect("idempotent replay");
        assert_eq!(
            batch_applied_at(&connection, "batch-1")
                .expect("seen")
                .as_deref(),
            Some(imported_at.as_str())
        );
        let audits: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM audit_events WHERE action='sync.batch_applied'",
                [],
                |row| row.get(0),
            )
            .expect("audit count");
        assert_eq!(audits, 1);
        assert_eq!(
            cursor(&connection, "pull").expect("cursor").as_deref(),
            Some("0")
        );

        advance_pull_cursor(&connection, "7").expect("ack succeeded");
        assert_eq!(
            cursor(&connection, "pull").expect("cursor").as_deref(),
            Some("7")
        );
    }

    #[test]
    fn lost_push_response_reuses_persisted_batch_envelope() {
        let mut connection = database();
        initialize_connection(&connection).unwrap();
        connection.execute_batch(
            "INSERT INTO users(id,display_name,username,password_hash,role,status,created_at,updated_at)
             VALUES ('op','Operador','operador','hash','owner','active','2026-01-01','2026-01-01');
             INSERT INTO patients(id,full_name,status,created_at,updated_at)
             VALUES ('patient-1','Paciente Teste','active','2026-01-01','2026-01-01');
             UPDATE sync_queue SET id='queue-1', status='sending' WHERE entity_id='patient-1';"
        ).unwrap();
        let mut envelope = BatchEnvelope {
            schema_version: 1,
            batch_id: "6b43390a-9089-45ad-920b-a9d1af4d70c9".into(),
            origin_device_id: "ee4e9f12-0a1f-4e59-aac6-44277b5786e9".into(),
            target_device_id: "18cc9817-dbd6-4fc0-89a4-eda41c00e098".into(),
            created_at: "2026-11-02T12:00:00Z".into(),
            expires_at: (Utc::now() + chrono::Duration::minutes(10)).to_rfc3339(),
            content_hash: "a".repeat(64),
            signature: "sig".into(),
            signer_public_key: "pub".into(),
            encryption: super::super::models::EncryptionMetadata {
                algorithm: "aes-256-gcm".into(),
                key_id: "clinic-key:v1".into(),
                nonce: "nonce".into(),
            },
            payload_base64: "payload".into(),
        };
        let config = SyncConfig {
            endpoint: "https://example.test".into(),
            clinic_id: "fixture".into(),
            device_id: envelope.origin_device_id.clone(),
            target_device_id: envelope.target_device_id.clone(),
            peer_signing_public_key: "fixture".into(),
            peer_signing_key_fingerprint: "fixture".into(),
            key_id: envelope.encryption.key_id.clone(),
            recipient_user_id: Some("op".into()),
            enabled: true,
        };
        save_config(&connection, &config).unwrap();
        let (_, ids) = prepare_outbox(&mut connection, &config, |queue| {
            assert_eq!(queue[0].queue_id, "queue-1");
            Ok(envelope.clone())
        })
        .unwrap()
        .unwrap();
        let (retried, retried_ids) =
            prepare_outbox(&mut connection, &config, |_| panic!("must reuse"))
                .unwrap()
                .unwrap();
        assert_eq!(retried.batch_id, envelope.batch_id);
        assert_eq!(
            serde_json::to_string(&retried).unwrap(),
            serde_json::to_string(&envelope).unwrap()
        );
        assert_eq!(retried_ids, ids);

        connection
            .execute(
                "UPDATE sync_queue SET status='pending', revision=2 WHERE id='queue-1'",
                [],
            )
            .unwrap();
        complete_outbox(&mut connection, &envelope.batch_id, &ids, "12").unwrap();
        assert_eq!(
            load_pending(&connection, "owner", "op", 100).unwrap()[0].revision,
            2
        );

        envelope.expires_at = "2026-01-01T00:00:00Z".into();
        save_outbox(&connection, &envelope, &ids).unwrap();
        let (replacement, _) = prepare_outbox(&mut connection, &config, |queue| {
            assert_eq!(queue[0].revision, 2);
            envelope.batch_id = Uuid::new_v4().to_string();
            Ok(envelope.clone())
        })
        .unwrap()
        .unwrap();
        assert_ne!(replacement.batch_id, retried.batch_id);
        assert_eq!(pending_count(&connection, &config).unwrap(), 1);
    }

    #[test]
    fn projection_uses_the_active_local_role_and_current_patient_link() {
        let connection = database();
        initialize_connection(&connection).unwrap();
        connection.execute_batch(
            "INSERT INTO users(id,display_name,username,password_hash,role,status,created_at,updated_at)
             VALUES ('psi','Psicóloga','psicologa','hash','psychologist','active','2026-01-01','2026-01-01'),
                    ('adm','Financeiro','financeiro','hash','finance','active','2026-01-01','2026-01-01');
             INSERT INTO patients(id,full_name,email_ciphertext,created_at,updated_at)
             VALUES ('p1','Paciente 1','contact-fixture','2026-01-01','2026-01-01'),
                    ('p2','Paciente 2','contact-fixture','2026-01-01','2026-01-01');
             INSERT INTO patient_professionals(patient_id,professional_id,created_at)
             VALUES ('p1','psi','2026-01-01');
             INSERT INTO clinical_records(id,patient_id,author_id,body_ciphertext,content_hash,created_at)
             VALUES ('r1','p1','psi','linked-record','hash-1','2026-01-01'),
                    ('r2','p2','psi','outside-record','hash-2','2026-01-01');
             INSERT INTO charges(id,patient_id,description,amount_minor,due_date,created_by,created_at,updated_at)
             VALUES ('c1','p1','private-description',10000,'2026-01-01','adm','2026-01-01','2026-01-01');"
        ).unwrap();
        let config = SyncConfig {
            endpoint: "https://example.test".into(),
            clinic_id: "clinic".into(),
            device_id: "desktop".into(),
            target_device_id: "phone".into(),
            peer_signing_public_key: "public".into(),
            peer_signing_key_fingerprint: "fingerprint".into(),
            key_id: "key-v1".into(),
            recipient_user_id: Some("psi".into()),
            enabled: true,
        };
        save_config(&connection, &config).unwrap();
        let role = projection::require_recipient(&connection, &config).unwrap();
        let mut items = load_pending(&connection, &role, "psi", 100).unwrap();
        items.sort_by_key(|item| item.entity_id.clone());
        assert_eq!(
            items
                .iter()
                .map(|item| item.entity_id.as_str())
                .collect::<Vec<_>>(),
            ["p1", "r1"]
        );
        assert!(!items[0].payload.to_string().contains("contact-fixture"));
        assert_eq!(items[1].payload["bodyCiphertext"], "linked-record");
        let finance = load_pending(&connection, "finance", "adm", 100).unwrap();
        assert_eq!(finance.len(), 1);
        assert_eq!(finance[0].entity_id, "c1");
        assert!(finance[0].payload.get("description").is_none());
        projection::bind_key(&connection, &config, &[7; 32]).unwrap();
        connection
            .execute_batch("INSERT INTO sync_outbox VALUES(1,'old','{}','[]','2026-01-01');")
            .unwrap();
        connection
            .execute(
                "DELETE FROM patient_professionals WHERE professional_id='psi'",
                [],
            )
            .unwrap();
        assert!(projection::require_recipient(&connection, &config).is_err());
        assert!(save_config(&connection, &config).is_err());

        assert!(load_outbox(&connection).unwrap().is_none());
        assert!(!get_config(&connection).unwrap().unwrap().enabled);
        connection.execute_batch("INSERT INTO patient_professionals(patient_id,professional_id,created_at) VALUES ('p1','psi','2026-01-01')").unwrap();
        assert!(projection::require_recipient(&connection, &config).is_err());
        assert!(save_config(&connection, &config).is_err());
        let retired = config.clone();
        let renewed = SyncConfig {
            target_device_id: "another-phone".into(),
            key_id: "key-v2".into(),
            peer_signing_key_fingerprint: "another-fingerprint".into(),
            ..config
        };
        save_config(&connection, &renewed).unwrap();
        assert!(projection::bind_key(&connection, &renewed, &[7; 32]).is_err());
        projection::bind_key(&connection, &renewed, &[8; 32]).unwrap();
        assert!(save_config(&connection, &retired).is_err());
        connection.execute_batch("UPDATE users SET status='inactive' WHERE id='psi';UPDATE users SET status='active' WHERE id='psi'").unwrap();
        assert!(projection::require_recipient(&connection, &renewed).is_err());
        assert!(save_config(&connection, &renewed).is_err());
        let events: i64 = connection
            .query_row(
                "SELECT count(*) FROM audit_events WHERE action='sync.pairing.retired'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(events, 2);
        // A fresh phone and key must also be refused for a custom role.
        let fresh = SyncConfig {
            target_device_id: "third-phone".into(),
            key_id: "key-v3".into(),
            peer_signing_key_fingerprint: "third-fingerprint".into(),
            ..renewed
        };
        assert!(projection::recipient_scope(&connection, "psi").is_ok());
        connection.execute_batch(
            "INSERT INTO local_roles(id,name,base,version,policy_json) VALUES('restricted','Restrito','psychologist',1,'{}');
             INSERT INTO local_role_members(user_id,role_id) VALUES('psi','restricted');"
        ).unwrap();
        assert!(projection::recipient_scope(&connection, "psi").is_err());
        assert!(save_config(&connection, &fresh).is_err());
        assert!(projection::recipient_scope(&connection, "adm").is_ok());
    }
}
