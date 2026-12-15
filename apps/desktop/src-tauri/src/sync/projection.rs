use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};

use super::{models::SyncConfig, SyncError};

pub fn recipient_scope(
    connection: &Connection,
    user_id: &str,
) -> Result<(String, String), SyncError> {
    let role: String = connection
        .query_row(
            "SELECT role FROM users WHERE id=?1 AND status='active' AND NOT EXISTS(SELECT 1 FROM local_role_members WHERE user_id=?1)",
            [user_id],
            |row| row.get(0),
        )
        .optional()?
        .ok_or_else(|| {
            SyncError::InvalidConfig("Selecione uma conta ativa sem cargo personalizado para o celular.".into())
        })?;
    let mut hash = Sha256::new();
    hash.update(b"psicodesk-mobile-scope-v1\0");
    hash.update(user_id.as_bytes());
    hash.update([0]);
    hash.update(role.as_bytes());
    if role == "psychologist" {
        let mut statement = connection.prepare(
            "SELECT patient_id FROM patient_professionals
             WHERE professional_id=?1 AND scope='clinical' ORDER BY patient_id",
        )?;
        for patient in statement.query_map([user_id], |row| row.get::<_, String>(0))? {
            hash.update([0]);
            hash.update(patient?.as_bytes());
        }
    }
    Ok((role, hex::encode(hash.finalize())))
}

pub fn require_recipient(
    connection: &Connection,
    config: &SyncConfig,
) -> Result<String, SyncError> {
    let id = config.recipient_user_id.as_deref().ok_or_else(|| {
        SyncError::InvalidConfig(
            "Configure o destinatário local e refaça o pareamento do celular.".into(),
        )
    })?;
    let (role, scope) = recipient_scope(connection, id)?;
    let current: bool = connection.query_row(
        "SELECT EXISTS(SELECT 1 FROM sync_config WHERE id=1 AND enabled=1 AND
           recipient_user_id=?1 AND recipient_scope=?2 AND target_device_id=?3 AND key_id=?4
           AND clinic_id=?5 AND device_id=?6 AND peer_signing_key_fingerprint=?7 AND endpoint=?8)",
        params![
            id,
            scope,
            config.target_device_id,
            config.key_id,
            config.clinic_id,
            config.device_id,
            config.peer_signing_key_fingerprint,
            config.endpoint
        ],
        |row| row.get(0),
    )?;
    if !current {
        return Err(SyncError::InvalidConfig(
            "O acesso do destinatário mudou. Revogue o pareamento anterior e configure um novo."
                .into(),
        ));
    }
    Ok(role)
}

pub fn bind_key(connection: &Connection, config: &SyncConfig, key: &[u8]) -> Result<(), SyncError> {
    let digest = hex::encode(Sha256::digest(key));
    connection.execute(
        "INSERT OR IGNORE INTO sync_pairing_keys(target_device_id,key_id,key_digest) VALUES (?1,?2,?3)",
        params![config.target_device_id, config.key_id, digest],
    )?;
    let bound: bool = connection.query_row(
        "SELECT EXISTS(SELECT 1 FROM sync_pairing_keys WHERE target_device_id=?1 AND key_id=?2 AND key_digest=?3)",
        params![config.target_device_id, config.key_id, digest],
        |row| row.get(0),
    )?;
    if !bound {
        return Err(SyncError::InvalidConfig(
            "A chave ou o dispositivo já pertence a um pareamento diferente.".into(),
        ));
    }
    Ok(())
}

// A escolha de tipos e vínculos ocorre no mesmo snapshot SQLite que produz a projeção.
pub const ALLOWED: &str = "
    ((?1 IN ('owner','admin') AND s.entity_type IN ('patient','appointment','charge','payment','document'))
     OR (?1='receptionist' AND s.entity_type IN ('patient','appointment','document'))
     OR (?1='finance' AND s.entity_type IN ('charge','payment'))
     OR (?1='psychologist' AND s.entity_type IN ('patient','appointment','clinicalRecord','document')
         AND (s.entity_type<>'appointment' OR s.professional_id=?2)
         AND EXISTS (SELECT 1 FROM patient_professionals
           WHERE patient_id=s.patient_id AND professional_id=?2 AND scope='clinical')))";
