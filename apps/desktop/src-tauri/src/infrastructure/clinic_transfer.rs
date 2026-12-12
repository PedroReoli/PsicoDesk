use std::{fs, path::Path};

use rusqlite::Connection;
use serde_json::{json, Value};

use crate::{error::AppError, security::document_crypto};

pub fn encode(
    connection: &Connection,
    document_root: &Path,
    key: &[u8],
) -> Result<Vec<u8>, AppError> {
    let mut entries = transfer_entries(connection)?;
    let mut document_bytes = 0usize;
    for entry in &mut entries {
        if let Some(source) = entry
            .as_object_mut()
            .and_then(|object| object.remove("source"))
        {
            let path = document_crypto::safe_document_path(
                document_root,
                source
                    .as_str()
                    .ok_or_else(|| AppError::Validation("Documento local inválido.".into()))?,
            )?;
            let encrypted = fs::read(path).map_err(AppError::from)?;
            let data = document_crypto::decrypt(&encrypted, key)?;
            document_bytes = document_bytes.saturating_add(data.len());
            if document_bytes > 24 * 1024 * 1024 {
                return Err(AppError::Validation(
                    "Os documentos excedem o limite desta transferência.".into(),
                ));
            }
            let content = std::str::from_utf8(data.as_slice()).map_err(|_| {
                AppError::Validation("Documento local em formato incompatível.".into())
            })?;
            entry["data"]["content"] = json!(content);
        }
    }
    let links = read_json(
        connection,
        r#"
        SELECT json_object('patientId',l.patient_id,'professional',u.username)
        FROM patient_professionals l JOIN users u ON u.id=l.professional_id
        WHERE l.scope='clinical' ORDER BY l.patient_id,u.username
    "#,
    )?;
    let data = serde_json::to_vec(&json!({ "version":1, "entries":entries, "links":links }))
        .map_err(|_| AppError::Internal("Não foi possível preparar a cópia.".into()))?;
    if data.len() > 24 * 1024 * 1024 {
        return Err(AppError::Validation(
            "A cópia excede o limite de 24 MiB da transferência.".into(),
        ));
    }
    Ok(data)
}

fn read_json(connection: &Connection, sql: &str) -> Result<Vec<Value>, AppError> {
    let mut statement = connection.prepare(sql)?;
    let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
    rows.map(|row| {
        serde_json::from_str(&row?)
            .map_err(|_| AppError::Internal("Dados locais incompatíveis.".into()))
    })
    .collect()
}

fn transfer_entries(connection: &Connection) -> Result<Vec<Value>, AppError> {
    let mut entries = read_json(
        connection,
        r#"
        SELECT json_object('id', id, 'module','patients','createdAt',created_at,'version',version,'data',
            json_object('name',full_name,'socialName',social_name,'birthDate',birth_date,'phone',phone_ciphertext,
                'email',email_ciphertext,'cpf',cpf_ciphertext,'guardian',guardian_name,'guardianPhone',guardian_phone_ciphertext,
                'notes',notes_ciphertext,'status',status)) FROM patients
        UNION ALL
        SELECT json_object('id', a.id,'module','schedule','createdAt',a.created_at,'version',a.version,'data',
            json_object('patientId', a.patient_id,'professionalId',u.username,'startsAt',a.starts_at,'endsAt',a.ends_at,
                'status',a.status,'kind',a.kind,'cancellationReason',a.cancellation_reason))
            FROM appointments a JOIN users u ON u.id=a.professional_id
        UNION ALL
        SELECT json_object('id', r.id,'module','records','createdAt',r.created_at,'version',1,'author',u.username,'data',
            json_object('patientId',r.patient_id,'appointmentId',r.appointment_id,'body',r.body_ciphertext,'amendmentOf',r.amendment_of))
            FROM clinical_records r JOIN users u ON u.id=r.author_id
        UNION ALL
        SELECT json_object('id',id,'module','billing','createdAt',created_at,'version',1,'data',
            json_object('patientId',patient_id,'description',description,'amount',amount_minor,'dueDate',due_date,
                'status',CASE WHEN status='paid' THEN 'pending' ELSE status END)) FROM charges
        UNION ALL
        SELECT json_object('id',id,'module','payments','createdAt',created_at,'version',1,'data',
            json_object('chargeId',charge_id,'amount',amount_minor,'method',method,'paidAt',paid_at)) FROM payments
        UNION ALL
        SELECT json_object('id',id,'module','documents','createdAt',created_at,'version',1,'source',encrypted_path,'data',
            json_object('patientId',patient_id,'title',title,'type',document_type)) FROM documents
        ORDER BY 1
    "#,
    )?;
    for entry in &mut entries {
        if let Some(fields) = entry["data"].as_object_mut() {
            fields.retain(|_, value| !value.is_null());
        }
    }
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infrastructure::database::Database;

    #[test]
    fn snapshot_copies_documents_from_sqlcipher_without_writing_plaintext_files() {
        let dir = tempfile::tempdir().unwrap();
        let key = [42u8; 32];
        let db = Database::open(&dir.path().join("local.db"), &key).unwrap();
        let document_id = "10000000-0000-4000-8000-000000000003";
        let file = format!("{document_id}.psd");
        db.connection.execute_batch(
            "INSERT INTO users(id,display_name,username,password_hash,role,created_at,updated_at) VALUES
             ('10000000-0000-4000-8000-000000000001','Titular','titular','sample','owner','2030-01-01T00:00:00Z','2030-01-01T00:00:00Z');
             INSERT INTO patients(id,full_name,created_at,updated_at) VALUES
             ('10000000-0000-4000-8000-000000000002','Pessoa sintética','2030-01-01T00:00:00Z','2030-01-01T00:00:00Z');"
        ).unwrap();
        db.connection.execute(
            "INSERT INTO documents(id,patient_id,title,document_type,encrypted_path,checksum,created_by,created_at)
             VALUES (?1,'10000000-0000-4000-8000-000000000002','Documento teste','report',?2,'sample','10000000-0000-4000-8000-000000000001','2030-01-01T00:00:00Z')",
            [document_id, &file],
        ).unwrap();
        let original = document_crypto::encrypt("Texto sintético".as_bytes(), &key).unwrap();
        fs::write(dir.path().join(&file), &original).unwrap();
        let body = encode(&db.connection, dir.path(), &key).unwrap();
        let transfer: Value = serde_json::from_slice(&body).unwrap();
        let entries = transfer["entries"].as_array().unwrap();
        assert_eq!(entries.len(), 2);
        let document = entries
            .iter()
            .find(|entry| entry["id"] == document_id)
            .unwrap();
        assert_eq!(document["data"]["content"], "Texto sintético");
        assert!(document.get("source").is_none());
        assert_eq!(fs::read(dir.path().join(file)).unwrap(), original);
    }
}
