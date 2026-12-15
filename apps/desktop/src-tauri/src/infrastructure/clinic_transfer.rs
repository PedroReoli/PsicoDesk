use std::{fs, path::Path};

use rusqlite::Connection;
use serde_json::{json, Value};

use crate::{error::AppError, security::document_crypto};

#[cfg(test)]
pub fn encode(
    connection: &Connection,
    document_root: &Path,
    key: &[u8],
) -> Result<Vec<u8>, AppError> {
    prepare(connection, document_root, key).map(|(payload, _)| payload)
}

pub fn prepare(
    connection: &Connection,
    document_root: &Path,
    key: &[u8],
) -> Result<(Vec<u8>, Value), AppError> {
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
    let summaries = read_json(
        connection,
        r#"
      SELECT json_object('patientId',s.patient_id,'author',u.username,'createdAt',s.created_at,'version',s.version,
        'input',json_set(json_remove(s.snapshot,'$.requestHash','$.author'),'$.requestId',s.id,'$.previousId',s.previous_id))
      FROM care_summary s JOIN users u ON u.id=s.author_id
      ORDER BY s.patient_id,s.kind,s.version
    "#,
    )?;
    let observations = read_json(
        connection,
        r#"
      SELECT json_object('patientId',o.patient_id,'author',u.username,'createdAt',o.created_at,
        'input',json_set(json_remove(o.snapshot,'$.requestHash','$.author'),'$.requestId',o.id))
      FROM observations o JOIN users u ON u.id=o.author_id
      ORDER BY o.voids IS NOT NULL,o.id
    "#,
    )?;
    // The portal uses a strict discriminated union. Omit null fields from the other variant.
    let consents = read_json(
        connection,
        r#"
      SELECT json_object('patientId',c.patient_id,'author',u.username,'createdAt',c.created_at,
        'input',json_set(CASE WHEN c.revokes IS NULL
          THEN json_remove(c.snapshot,'$.requestHash','$.author','$.revokes')
          ELSE json_remove(c.snapshot,'$.requestHash','$.author','$.scope','$.purpose','$.recipient','$.expiresOn')
          END,'$.requestId',c.id))
      FROM consents c LEFT JOIN users u ON u.id=c.author_id
      ORDER BY c.revokes IS NOT NULL,c.id
    "#,
    )?;
    let follow_ups = read_json(
        connection,
        r#"
      SELECT json_object('patientId',f.patient_id,'author',u.username,'createdAt',f.created_at,
        'version',json_extract(f.snapshot,'$.version'),'taskId',f.task_id,
        'input',json(CASE json_extract(f.snapshot,'$.action')
         WHEN 'create' THEN json_patch(json_object('requestId',f.id,'action','create','kind',json_extract(f.snapshot,'$.kind'),
           'description',json_extract(f.snapshot,'$.description'),'assigneeId',a.username,'dueDate',f.due_date),
           json_object('goal',json_extract(f.snapshot,'$.goal'),'destination',json_extract(f.snapshot,'$.destination'),'requestedOn',json_extract(f.snapshot,'$.exam.requestedOn')))
         WHEN 'assess' THEN json_object('requestId',f.id,'action','assess','previousId',f.previous_id,
           'progress',json_extract(f.snapshot,'$.progress'),'assessment',json_extract(f.snapshot,'$.assessment'),'dueDate',f.due_date)
         WHEN 'update' THEN json_object('requestId',f.id,'action','update','previousId',f.previous_id,
           'progress',json_extract(f.snapshot,'$.progress'),'assigneeId',a.username,'dueDate',f.due_date)
         ELSE json_patch(json_object('requestId',f.id,'action',json_extract(f.snapshot,'$.action'),'previousId',f.previous_id,
           'progress',json_extract(f.snapshot,'$.progress')),json_object('reply',json_extract(f.snapshot,'$.reply'),
            'result',CASE WHEN json_extract(f.snapshot,'$.action') IN ('receive','correct') THEN json_extract(f.snapshot,'$.exam.result') END,
            'attempt',CASE WHEN json_extract(f.snapshot,'$.action')='attempt' THEN json_extract(f.snapshot,'$.exam.attempt') END,
            'reviewedOn',CASE WHEN json_extract(f.snapshot,'$.action')='review' THEN json_extract(f.snapshot,'$.exam.review.reviewedOn') END,
            'assessment',CASE WHEN json_extract(f.snapshot,'$.action')='done' THEN json_extract(f.snapshot,'$.assessment') END,
            'communication',json_extract(f.snapshot,'$.exam.communication'))) END))
      FROM follow_ups f JOIN users u ON u.id=f.author_id JOIN users a ON a.id=f.assignee_id
      ORDER BY f.task_id,json_extract(f.snapshot,'$.version')
    "#,
    )?;
    let count =
        entries.len() + summaries.len() + observations.len() + follow_ups.len() + consents.len();
    if count > 30000 || links.len() > 30000 {
        return Err(AppError::Validation(
            "A transferência aceita até 30 mil registros e 30 mil vínculos.".into(),
        ));
    }
    let data = serde_json::to_vec(
        &json!({ "version":3, "consents":consents, "entries":entries, "links":links,
       "summaries":summaries,"observations":observations,"followUps":follow_ups }),
    )
    .map_err(|_| AppError::Internal("Não foi possível preparar a cópia.".into()))?;
    if data.len() > 24 * 1024 * 1024 {
        return Err(AppError::Validation(
            "A cópia excede o limite de 24 MiB da transferência.".into(),
        ));
    }
    let open_tasks:i64=connection.query_row("SELECT count(*) FROM follow_ups f WHERE state='open' AND NOT EXISTS(SELECT 1 FROM follow_ups n WHERE n.previous_id=f.id)",[],|r|r.get(0))?;
    let mut counts = json!({"links":links.len(),"summaries":summaries.len(),"observations":observations.len(),"followUps":follow_ups.len(),"openTasks":open_tasks});
    for action in ["grant", "decline", "revoke"] {
        counts["consents"][action] = json!(consents
            .iter()
            .filter(|e| e["input"]["action"] == action)
            .count());
    }
    for module in [
        "patients",
        "schedule",
        "records",
        "billing",
        "payments",
        "documents",
    ] {
        counts[module] = json!(entries.iter().filter(|e| e["module"] == module).count());
    }
    Ok((data, counts))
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

    #[test]
    fn shared_transfer_fixture_preserves_clinical_history() {
        let dir = tempfile::tempdir().unwrap();
        let key = [42u8; 32];
        let db = Database::open(&dir.path().join("test.db"), &key).unwrap();
        let user = "10000000-0000-4000-8000-000000000001";
        let patient = "10000000-0000-4000-8000-000000000002";
        db.connection.execute_batch("INSERT INTO users(id,display_name,username,password_hash,role,created_at,updated_at) VALUES
   ('10000000-0000-4000-8000-000000000001','Joana','joana','sample','psychologist','2025-01-01','2025-01-01');
   INSERT INTO patients(id,full_name,created_at,updated_at) VALUES
   ('10000000-0000-4000-8000-000000000002','Pessoa sintética','2025-01-01T00:00:00Z','2025-01-01T00:00:00Z');
   INSERT INTO patient_professionals(patient_id,professional_id,created_at) SELECT patients.id,users.id,'2025-01-01' FROM patients,users;").unwrap();
        let id = |n: u32| format!("20000000-0000-4000-8000-{n:012}");
        for data in [
            json!({"kind":"allergies","requestId":id(1),"previousId":null,"status":"unknown","items":[],"source":"Entrevista","review":"Relato inicial"}),
            json!({"kind":"allergies","requestId":id(2),"previousId":id(1),"status":"reported","items":[{"substance":"Exemplo","reaction":"Reação sintética","severity":"unknown","certainty":"suspected","when":"Não informado"}],"source":"Entrevista","review":"Revisão sintética"}),
            json!({"kind":"medications","requestId":id(3),"previousId":null,"status":"none","items":[],"source":"Entrevista","review":"Revisão inicial"}),
        ] {
            db.review_summary(user, patient, serde_json::from_value(data).unwrap())
                .unwrap();
        }
        for data in [
            json!({"action":"measure","requestId":id(4),"indicator":"Teste","unit":"kg","method":"Versão 1","value":"1.000123","observedOn":"2025-01-01","context":"Texto de teste"}),
            json!({"action":"void","requestId":id(5),"voids":id(4),"reason":"Erro sintético"}),
        ] {
            db.record_observation(user, patient, serde_json::from_value(data).unwrap())
                .unwrap();
        }
        for data in [
            json!({"action":"create","requestId":id(6),"kind":"review","description":"Revisar plano","assigneeId":user,"dueDate":"2025-02-01"}),
            json!({"action":"update","requestId":id(7),"previousId":id(6),"progress":"Reagendado","assigneeId":user,"dueDate":"2025-02-02"}),
            json!({"action":"done","requestId":id(8),"previousId":id(7),"progress":"Revisão encerrada"}),
            json!({"action":"create","requestId":id(9),"kind":"return","description":"Novo retorno","assigneeId":user,"dueDate":"2025-03-01"}),
        ] {
            db.change_follow_up(user, patient, serde_json::from_value(data).unwrap())
                .unwrap();
        }
        let referrals: Value = serde_json::from_str(include_str!(
            "../../../../api/src/clinic/fixtures/referral-v3.json"
        ))
        .unwrap();
        let exams: Value = serde_json::from_str(include_str!(
            "../../../../api/src/clinic/fixtures/exam-v3.json"
        ))
        .unwrap();
        let goals: Value = serde_json::from_str(include_str!(
            "../../../../api/src/clinic/fixtures/goal-v3.json"
        ))
        .unwrap();
        for row in referrals
            .as_array()
            .unwrap()
            .iter()
            .chain(exams.as_array().unwrap())
            .chain(goals.as_array().unwrap())
        {
            let mut input = row["input"].clone();
            if input["assigneeId"].is_string() {
                input["assigneeId"] = json!(user);
            }
            db.change_follow_up(user, patient, serde_json::from_value(input).unwrap())
                .unwrap();
        }
        let historical = "10000000-0000-4000-8000-000000000003";
        db.connection.execute_batch("INSERT INTO users(id,display_name,username,password_hash,role,created_at,updated_at) VALUES
          ('10000000-0000-4000-8000-000000000003','Titular','titular','sample','psychologist','2025-01-01','2025-01-01');
          INSERT INTO patient_professionals(patient_id,professional_id,created_at) VALUES
          ('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','2025-01-01');").unwrap();
        let decisions: Value = serde_json::from_str(include_str!(
            "../../../../api/src/clinic/fixtures/consents-v3.json"
        ))
        .unwrap();
        for row in decisions.as_array().unwrap() {
            let actor = if row["author"] == "joana" {
                user
            } else {
                historical
            };
            db.record_consent(
                actor,
                patient,
                serde_json::from_value(row["input"].clone()).unwrap(),
            )
            .unwrap();
        }
        db.connection
            .execute(
                "DELETE FROM patient_professionals WHERE professional_id=?1",
                [historical],
            )
            .unwrap();
        db.add_restricted_note(patient, user, "Esta nota nunca sai da base", None)
            .unwrap();
        let (encoded, counts) = prepare(&db.connection, dir.path(), &key).unwrap();
        assert_eq!(
            counts,
            json!({"patients":1,"schedule":0,"records":0,"billing":0,"payments":0,"documents":0,"links":1,"summaries":3,"observations":2,"consents":{"grant":1,"decline":1,"revoke":1},"followUps":18,"openTasks":1})
        );
        let text = std::str::from_utf8(&encoded).unwrap();
        assert!(!text.contains("Esta nota") && !text.contains("requestHash"));
        let mut copy: Value = serde_json::from_slice(&encoded).unwrap();
        for section in ["summaries", "observations", "followUps", "consents"] {
            for (i, row) in copy[section].as_array_mut().unwrap().iter_mut().enumerate() {
                assert!(
                    chrono::DateTime::parse_from_rfc3339(row["createdAt"].as_str().unwrap())
                        .is_ok()
                );
                row["createdAt"] = json!(format!("2025-01-02T10:00:{i:02}Z"));
            }
        }
        let mut expected: Value = serde_json::from_str(include_str!(
            "../../../../api/src/clinic/fixtures/transfer-v2.json"
        ))
        .unwrap();
        expected["version"] = json!(3);
        expected["consents"] = decisions;
        expected["followUps"]
            .as_array_mut()
            .unwrap()
            .extend(referrals.as_array().unwrap().iter().cloned());
        expected["followUps"]
            .as_array_mut()
            .unwrap()
            .extend(exams.as_array().unwrap().iter().cloned());
        expected["followUps"]
            .as_array_mut()
            .unwrap()
            .extend(goals.as_array().unwrap().iter().cloned());
        assert_eq!(copy, expected);
    }
}
