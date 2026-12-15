use serde_json::json;
use tempfile::tempdir;

use crate::{
    domain::models::{
        CreateAppointmentInput, CreateChargeInput, CreatePatientInput, RegisterDocumentInput,
        RegisterPaymentInput, Role,
    },
    error::AppError,
    infrastructure::{backup, database::Database},
};

fn test_database() -> (tempfile::TempDir, Database, [u8; 32]) {
    let directory = tempdir().expect("temporary directory");
    let key = [0x42; 32];
    let database = Database::open(&directory.path().join("healthly-test.db"), &key)
        .expect("encrypted database");
    (directory, database, key)
}

#[test]
fn critical_local_workflow_persists_and_rejects_invalid_transitions() {
    let (_directory, mut database, _key) = test_database();
    let owner = database
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    let psychologist = database
        .insert_user(
            "Psicóloga Teste",
            "psi.teste",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00000"),
        )
        .expect("psychologist");
    let other_psychologist = database
        .insert_user(
            "Outro Profissional",
            "psi.outro",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00001"),
        )
        .expect("other psychologist");
    let patient = database
        .insert_patient(
            &CreatePatientInput {
                full_name: "Paciente Local".into(),
                social_name: None,
                birth_date: Some("1990-01-02".into()),
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: Some(psychologist.id.clone()),
            },
            Some(&psychologist.id),
        )
        .expect("patient");

    let original = database.care_team(&patient.id).unwrap();
    assert_eq!(original, vec![psychologist.id.clone()]);
    database
        .replace_care_team(
            &patient.id,
            &original,
            &[psychologist.id.clone(), other_psychologist.id.clone()],
            &owner.id,
        )
        .unwrap();
    assert!(database
        .professional_can_access_patient(&other_psychologist.id, &patient.id)
        .unwrap());
    assert!(database
        .replace_care_team(&patient.id, &original, &[], &owner.id)
        .is_err());
    let both = database.care_team(&patient.id).unwrap();
    assert!(database
        .replace_care_team(&patient.id, &both, &[owner.id.clone()], &owner.id)
        .is_err());
    assert_eq!(database.care_team(&patient.id).unwrap(), both);
    database
        .replace_care_team(&patient.id, &both, &original, &owner.id)
        .unwrap();

    let clinical_options = database
        .list_patient_options(Some(&psychologist.id))
        .expect("scoped patients");
    assert_eq!(clinical_options.len(), 1);
    assert_eq!(clinical_options[0].id, patient.id);
    assert_eq!(
        database
            .list_active_psychologists()
            .expect("directory")
            .len(),
        2
    );

    let appointment_input = CreateAppointmentInput {
        patient_id: patient.id.clone(),
        professional_id: psychologist.id.clone(),
        starts_at: "2026-11-03T12:00:00Z".into(),
        ends_at: "2026-11-03T13:00:00Z".into(),
        kind: "individual".into(),
        recurrence_id: None,
    };
    let appointment = database
        .insert_appointment(&appointment_input, &owner.id)
        .expect("appointment");
    assert!(matches!(
        database.insert_appointment(&appointment_input, &owner.id),
        Err(AppError::Conflict(_))
    ));
    let other_patient = database
        .insert_patient(
            &CreatePatientInput {
                full_name: "Paciente de Outro Profissional".into(),
                social_name: None,
                birth_date: None,
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: Some(other_psychologist.id.clone()),
            },
            Some(&other_psychologist.id),
        )
        .expect("other patient");
    let other_appointment = database
        .insert_appointment(
            &CreateAppointmentInput {
                patient_id: other_patient.id.clone(),
                professional_id: other_psychologist.id.clone(),
                starts_at: "2026-11-03T14:00:00Z".into(),
                ends_at: "2026-11-03T15:00:00Z".into(),
                kind: "individual".into(),
                recurrence_id: None,
            },
            &owner.id,
        )
        .expect("other appointment");
    assert!(!database
        .professional_can_access_patient(&psychologist.id, &other_patient.id)
        .expect("scope"));
    assert!(!database
        .professional_owns_appointment(&psychologist.id, &other_appointment.id)
        .expect("ownership"));
    assert_ne!(
        other_appointment.patient_id, patient.id,
        "prontuário não pode vincular atendimento de outro paciente"
    );
    assert_eq!(
        database
            .list_appointments(
                "2026-11-03T00:00:00Z",
                "2026-11-04T00:00:00Z",
                &psychologist.id,
            )
            .expect("scoped schedule")
            .len(),
        1
    );
    assert_eq!(
        database
            .list_appointments("2026-11-03T00:00:00Z", "2026-11-04T00:00:00Z", &owner.id,)
            .expect("full schedule")
            .len(),
        2
    );

    let record = database
        .insert_clinical_record(
            &patient.id,
            &psychologist.id,
            Some(&appointment.id),
            "Evolução clínica inicial.",
            None,
        )
        .expect("clinical record");
    let amendment = database
        .insert_clinical_record(
            &patient.id,
            &psychologist.id,
            Some(&appointment.id),
            "Adendo preservando o registro original.",
            Some(&record.id),
        )
        .expect("amendment");
    assert_eq!(amendment.amendment_of.as_deref(), Some(record.id.as_str()));

    let charge = database
        .insert_charge(
            &CreateChargeInput {
                patient_id: patient.id.clone(),
                description: "Sessão individual".into(),
                amount_minor: 20_000,
                due_date: "2000-01-01".into(),
            },
            &owner.id,
        )
        .expect("charge");
    assert_eq!(charge.status, "overdue");
    let partial = RegisterPaymentInput {
        amount_minor: 5_000,
        method: "pix".into(),
        paid_at: "2026-11-03T13:00:00Z".into(),
    };
    database
        .register_payment(&charge.id, &partial, &owner.id)
        .expect("partial");
    assert_eq!(
        database.list_charges(Some("overdue")).expect("overdue")[0].paid_minor,
        5_000
    );
    let overpayment = RegisterPaymentInput {
        amount_minor: 15_001,
        method: "pix".into(),
        paid_at: "2026-11-03T13:05:00Z".into(),
    };
    assert!(matches!(
        database.register_payment(&charge.id, &overpayment, &owner.id),
        Err(AppError::Validation(_))
    ));
    database
        .register_payment(
            &charge.id,
            &RegisterPaymentInput {
                amount_minor: 15_000,
                method: "pix".into(),
                paid_at: "2026-11-03T13:05:00Z".into(),
            },
            &owner.id,
        )
        .expect("payment");
    assert_eq!(database.list_charges(Some("paid")).expect("paid").len(), 1);

    database
        .insert_document(
            &RegisterDocumentInput {
                patient_id: Some(patient.id),
                title: "Declaração de comparecimento".into(),
                document_type: "declaration".into(),
                template_version: 1,
                encrypted_path: "document.psd".into(),
                checksum: "sha256:test".into(),
            },
            &owner.id,
        )
        .expect("document metadata");
    assert_eq!(
        database
            .list_documents(None, &owner.id)
            .expect("documents")
            .len(),
        1
    );

    database
        .upsert_setting("session_policy", &json!({"autoLockMinutes": 30}), &owner.id)
        .expect("session policy");
    assert_eq!(
        database
            .get_setting("session_policy")
            .expect("setting")
            .expect("persisted")
            .value,
        json!({"autoLockMinutes": 30})
    );
}

#[test]
fn encrypted_backup_restores_previous_consistent_state() {
    let (directory, mut database, key) = test_database();
    let owner = database
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    let backup_dir = directory.path().join("backups");
    let snapshot = backup::create(&database, &key, &backup_dir).expect("backup");

    database
        .insert_patient(
            &CreatePatientInput {
                full_name: "Paciente posterior".into(),
                social_name: None,
                birth_date: None,
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: None,
            },
            None,
        )
        .expect("patient after snapshot");
    assert_eq!(
        database
            .list_patient_options(None)
            .expect("before restore")
            .len(),
        1
    );

    backup::restore(&mut database, &key, &backup_dir, &snapshot.id).expect("restore");
    assert!(database.has_users().expect("owner remains"));
    assert_eq!(database.list_users().expect("users")[0].id, owner.id);
    assert!(database
        .list_patient_options(None)
        .expect("after restore")
        .is_empty());

    let wrong_key = [0x24; 32];
    assert!(Database::open(&directory.path().join("healthly-test.db"), &wrong_key).is_err());
}

#[test]
fn login_lock_state_persists_and_is_cleared_after_valid_authentication() {
    let (_directory, database, _key) = test_database();
    assert!(!database.has_users().expect("empty bootstrap state"));
    let user = database
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    assert!(database.has_users().expect("configured bootstrap state"));
    database
        .record_login_failure(&user.id, 5, Some("2099-01-01T00:00:00Z"))
        .expect("locked login");
    let locked = database
        .find_user_credential("OWNER")
        .expect("credential")
        .expect("user");
    assert_eq!(locked.failed_login_attempts, 5);
    assert_eq!(locked.locked_until.as_deref(), Some("2099-01-01T00:00:00Z"));
    database
        .clear_login_failures(&user.id)
        .expect("clear login failures");
    let cleared = database
        .find_user_credential("owner")
        .expect("credential")
        .expect("user");
    assert_eq!(cleared.failed_login_attempts, 0);
    assert!(cleared.locked_until.is_none());
}

#[test]
fn local_audit_paginates_and_excludes_internal_metadata() {
    let (_directory, db, _key) = test_database();
    let owner = db
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    for index in 0..27 {
        db.insert_audit_event(
            Some(&owner.id),
            &format!("document.event_{index}"),
            "document",
            Some("fixture-entity-secret"),
            "success",
            &json!({"secret": "fixture-body-secret"}),
        )
        .expect("audit event");
    }
    db.insert_audit_event(None, "auth.login", "user", None, "denied", &json!({}))
        .expect("denial");

    let page = db
        .list_local_audit_events(None, Some("success"), None)
        .expect("first page");
    assert_eq!(page.items.len(), 25);
    assert_eq!(page.items[0].action, "document.event_26");
    let serialized = serde_json::to_string(&page).expect("public view");
    assert!(!serialized.contains("fixture-entity-secret"));
    assert!(!serialized.contains("fixture-body-secret"));
    assert!(serialized.contains("Responsável · @owner"));

    let next = db
        .list_local_audit_events(page.next_cursor.as_deref(), Some("success"), None)
        .expect("next page");
    assert_eq!(next.items.len(), 2);
    assert_eq!(next.items[0].action, "document.event_1");
    assert!(next.next_cursor.is_none());
    assert!(db.list_local_audit_events(Some("-1"), None, None).is_err());
}

#[test]
fn restricted_history_is_separate_and_survives_encrypted_backup() {
    let (_directory, mut database, _key) = test_database();
    let owner = database
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    let psychologist = database
        .insert_user(
            "Psicóloga Teste",
            "psi.teste",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00000"),
        )
        .expect("psychologist");
    let other_psychologist = database
        .insert_user(
            "Outro Profissional",
            "psi.outro",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00001"),
        )
        .expect("other psychologist");
    let patient = database
        .insert_patient(
            &CreatePatientInput {
                full_name: "Paciente Local".into(),
                social_name: None,
                birth_date: Some("1990-01-02".into()),
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: Some(psychologist.id.clone()),
            },
            Some(&psychologist.id),
        )
        .expect("patient");

    let original = database.care_team(&patient.id).unwrap();
    assert_eq!(original, vec![psychologist.id.clone()]);
    database
        .replace_care_team(
            &patient.id,
            &original,
            &[psychologist.id.clone(), other_psychologist.id.clone()],
            &owner.id,
        )
        .unwrap();

    crate::sync::initialize_connection(&database.connection).unwrap();
    let private = "Dados sintéticos exclusivos";
    let note = database
        .add_restricted_note(&patient.id, &psychologist.id, private, None)
        .unwrap();
    assert!(database
        .restricted_notes(&patient.id, &other_psychologist.id)
        .unwrap()
        .is_empty());
    assert!(database
        .add_restricted_note(
            &patient.id,
            &other_psychologist.id,
            "Adendo indevido",
            Some(&note.id)
        )
        .is_err());
    assert!(database
        .list_clinical_records(&patient.id)
        .unwrap()
        .is_empty());
    assert!(database.find_clinical_record(&note.id).unwrap().is_none());
    assert!(database
        .connection
        .execute("DELETE FROM restricted_notes", [])
        .is_err());
    assert!(database
        .connection
        .execute("UPDATE restricted_notes SET body_ciphertext='erro'", [])
        .is_err());
    let queued: i64 = database
        .connection
        .query_row(
            "SELECT COUNT(*) FROM sync_queue WHERE entity_id=?1 OR payload_json LIKE ?2",
            rusqlite::params![note.id, format!("%{private}%")],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(queued, 0);
    let transfer = crate::infrastructure::clinic_transfer::encode(
        &database.connection,
        _directory.path(),
        &_key,
    )
    .unwrap();
    assert!(!String::from_utf8(transfer).unwrap().contains(private));
    let copies = _directory.path().join("copies");
    let copy = backup::create(&database, &_key, &copies).unwrap();
    database
        .add_restricted_note(
            &patient.id,
            &psychologist.id,
            "Adendo sintético",
            Some(&note.id),
        )
        .unwrap();
    assert_eq!(
        database
            .restricted_notes(&patient.id, &psychologist.id)
            .unwrap()
            .len(),
        2
    );
    let current = database.care_team(&patient.id).unwrap();
    database
        .replace_care_team(&patient.id, &current, &[], &owner.id)
        .unwrap();
    assert!(database
        .restricted_notes(&patient.id, &psychologist.id)
        .is_err());
    backup::restore(&mut database, &_key, &copies, &copy.id).unwrap();
    let restored = database
        .restricted_notes(&patient.id, &psychologist.id)
        .unwrap();
    assert_eq!(restored.len(), 1);
    assert_eq!(restored[0].body, private);
}

#[test]
fn care_reports_preserve_versions_and_author_boundaries() {
    let (_directory, mut database, _key) = test_database();
    let owner = database
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    let psychologist = database
        .insert_user(
            "Psicóloga Teste",
            "psi.teste",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00000"),
        )
        .expect("psychologist");
    let other_psychologist = database
        .insert_user(
            "Outro Profissional",
            "psi.outro",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00001"),
        )
        .expect("other psychologist");
    let patient = database
        .insert_patient(
            &CreatePatientInput {
                full_name: "Paciente Local".into(),
                social_name: None,
                birth_date: Some("1990-01-02".into()),
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: Some(psychologist.id.clone()),
            },
            Some(&psychologist.id),
        )
        .expect("patient");

    let original = database.care_team(&patient.id).unwrap();
    assert_eq!(original, vec![psychologist.id.clone()]);
    database
        .replace_care_team(
            &patient.id,
            &original,
            &[psychologist.id.clone(), other_psychologist.id.clone()],
            &owner.id,
        )
        .unwrap();

    use uuid::Uuid;
    let draft_id = Uuid::new_v4();
    let review_id = Uuid::new_v4();
    let mut draft = json!({"requestId":draft_id,"action":"draft","draft":{"title":"Relatório psicológico","requester":"Solicitante","recipient":"Receptor","purpose":"Finalidade de teste","place":"Cidade","body":"Conteúdo reservado do relatório fictício."}});
    let save = |payload: serde_json::Value| {
        database.change_report(
            &patient.id,
            &psychologist.id,
            serde_json::from_value(payload).unwrap(),
        )
    };
    assert!(save(draft.clone()).is_err());
    draft["draft"]["validity"] = json!("Validade de teste");
    save(draft.clone()).unwrap();
    save(draft.clone()).unwrap();
    assert!(database
        .print_report(&patient.id, &psychologist.id, &draft_id.to_string())
        .is_err());
    let mut changed = draft.clone();
    changed["draft"]["place"] = json!("Outra localidade");
    assert!(save(changed).is_err());
    let review =
        json!({"requestId":review_id,"previousId":draft_id,"action":"review","confirmed":true});
    assert!(database
        .change_report(
            &patient.id,
            &other_psychologist.id,
            serde_json::from_value(review.clone()).unwrap()
        )
        .is_err());
    database
        .connection
        .execute(
            "UPDATE patients SET full_name='Nome atualizado' WHERE id=?1",
            [&patient.id],
        )
        .unwrap();
    assert!(save(review.clone()).is_err());
    database
        .connection
        .execute(
            "UPDATE patients SET full_name='Paciente Local' WHERE id=?1",
            [&patient.id],
        )
        .unwrap();
    save(review).unwrap();
    assert!(database
        .print_report(&patient.id, &other_psychologist.id, &review_id.to_string())
        .is_err());
    let printed = database
        .print_report(&patient.id, &psychologist.id, &review_id.to_string())
        .unwrap();
    assert_eq!(printed["draft"], draft["draft"]);
    assert_eq!(printed["author"], "Psicóloga Teste · CRP 00/00000");
    assert!(database
        .care_reports(&patient.id, &other_psychologist.id, None)
        .unwrap()["items"]
        .as_array()
        .unwrap()
        .is_empty());
    let mut receipt = json!({"requestId":Uuid::new_v4(),"previousId":review_id,"action":"deliver","confirmed":true,"delivery":{"receivedBy":"Receptor","authority":"Vínculo conferido","channel":"Presencial","deliveredAt":chrono::Utc::now(),"reference":"Protocolo sintético","feedback":"Orientações realizadas"}});
    assert!(save(receipt.clone()).is_err());
    receipt["delivery"]["interview"] =
        json!({"status":"held","occurredAt":"2999-01-01T12:00:00Z","participants":"Destinatário"});
    assert!(save(receipt.clone()).is_err());
    receipt["delivery"]["interview"] =
        json!({"status":"prevented","reason":"Impossibilidade sintética"});
    save(receipt.clone()).unwrap();
    save(receipt).unwrap();
    assert!(database
        .print_report(&patient.id, &psychologist.id, &review_id.to_string())
        .is_err());
    let all = database
        .care_reports(&patient.id, &psychologist.id, None)
        .unwrap();
    assert_eq!(all["items"].as_array().unwrap().len(), 3);
    assert_eq!(all["items"][0]["action"], "deliver");
    assert_eq!(
        all["items"][0]["delivery"]["interview"]["reason"],
        "Impossibilidade sintética"
    );
    assert!(all["items"][1]["delivery"].is_null());
    assert!(database
        .connection
        .execute("DELETE FROM care_reports", [])
        .is_err());
    let transfer = crate::infrastructure::clinic_transfer::encode(
        &database.connection,
        _directory.path(),
        &_key,
    )
    .unwrap();
    assert!(!String::from_utf8(transfer)
        .unwrap()
        .contains("Conteúdo reservado"));
}

#[test]
fn follow_up_reassignment_and_history_respect_team_access() {
    let (_directory, mut database, _key) = test_database();
    let owner = database
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    let psychologist = database
        .insert_user(
            "Psicóloga Teste",
            "psi.teste",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00000"),
        )
        .expect("psychologist");
    let other_psychologist = database
        .insert_user(
            "Outro Profissional",
            "psi.outro",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00001"),
        )
        .expect("other psychologist");
    let patient = database
        .insert_patient(
            &CreatePatientInput {
                full_name: "Paciente Local".into(),
                social_name: None,
                birth_date: Some("1990-01-02".into()),
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: Some(psychologist.id.clone()),
            },
            Some(&psychologist.id),
        )
        .expect("patient");

    let original = database.care_team(&patient.id).unwrap();
    assert_eq!(original, vec![psychologist.id.clone()]);
    database
        .replace_care_team(
            &patient.id,
            &original,
            &[psychologist.id.clone(), other_psychologist.id.clone()],
            &owner.id,
        )
        .unwrap();

    let task = uuid::Uuid::new_v4();
    let update = uuid::Uuid::new_v4();
    let close = uuid::Uuid::new_v4();
    let save = |actor: &str, input: serde_json::Value| {
        database.change_follow_up(actor, &patient.id, serde_json::from_value(input).unwrap())
    };
    let list = |q: serde_json::Value| {
        database
            .follow_ups(&psychologist.id, serde_json::from_value(q).unwrap())
            .unwrap()["items"]
            .clone()
    };
    let create = json!({"action":"create","requestId":task,"description":"Conferir retorno","kind":"return","assigneeId":other_psychologist.id,"dueDate":"2027-01-20"});
    assert!(save(&owner.id, create.clone()).is_err());
    save(&psychologist.id, create.clone()).unwrap();
    save(&psychologist.id, create).unwrap();
    assert_eq!(list(json!({})).as_array().unwrap().len(), 1);
    assert_eq!(list(json!({"mine":"true"})), json!([]));
    assert_eq!(
        list(json!({"dueFrom":"2027-01-20","dueTo":"2027-01-20"}))[0]["available"],
        true
    );
    assert_eq!(list(json!({"dueFrom":"2027-01-21"})), json!([]));
    assert_eq!(list(json!({"dueTo":"2027-01-19"})), json!([]));
    assert_eq!(list(json!({"unavailable":"true"})), json!([]));
    for bad in [
        json!({"dueTo":"2027-02-30"}),
        json!({"dueFrom":"2027-01-21","dueTo":"2027-01-20"}),
        json!({"patientId":patient.id,"taskId":task,"dueFrom":"2027-01-01"}),
        json!({"unavailable":"true","state":"closed"}),
    ] {
        assert!(matches!(
            database.follow_ups(&psychologist.id, serde_json::from_value(bad).unwrap()),
            Err(AppError::Validation(_))
        ));
    }
    database.save_local_role(&owner.id,serde_json::from_value(json!({"name":"Consulta clínica","version":0,"base":"psychologist","members":[other_psychologist.id],"policy":{"patients":"none","schedule":"none","records":"read","documents":"none","finance":"none"}})).unwrap()).unwrap();
    assert_eq!(
        list(json!({"unavailable":"true","dueTo":"2027-01-20"}))[0]["available"],
        false
    );
    assert_eq!(
        database
            .follow_up_team(&psychologist.id, &patient.id)
            .unwrap()
            .len(),
        1
    );
    assert!(save(&psychologist.id,json!({"action":"create","requestId":uuid::Uuid::new_v4(),"description":"Novo retorno","kind":"return","assigneeId":other_psychologist.id,"dueDate":"2027-01-20"})).is_err());
    let mut role = database.list_local_roles(&owner.id).unwrap().remove(0);
    role.policy.records = crate::infrastructure::database::local_roles::Level::Write;
    database.save_local_role(&owner.id, role).unwrap();
    assert_eq!(list(json!({"unavailable":"true"})), json!([]));
    assert_eq!(
        database
            .follow_up_team(&psychologist.id, &patient.id)
            .unwrap()
            .len(),
        2
    );
    let done = json!({"action":"done","requestId":close,"previousId":task,"progress":"Retorno confirmado"});
    assert!(save(&psychologist.id, done.clone()).is_err());
    let both = database.care_team(&patient.id).unwrap();
    database
        .replace_care_team(&patient.id, &both, &original, &owner.id)
        .unwrap();
    assert!(save(&other_psychologist.id, done.clone()).is_err());
    assert_eq!(list(json!({}))[0]["available"], false);
    assert_eq!(
        database
            .follow_up_team(&psychologist.id, &patient.id)
            .unwrap()
            .len(),
        1
    );
    save(&psychologist.id,json!({"action":"update","requestId":update,"previousId":task,"assigneeId":psychologist.id,"progress":"Assumo retorno","dueDate":"2027-01-18"})).unwrap();
    assert!(save(&psychologist.id, done).is_err());
    save(&psychologist.id,json!({"action":"done","requestId":close,"previousId":update,"progress":"Retorno confirmado"})).unwrap();
    assert_eq!(list(json!({})), json!([]));
    assert_eq!(list(json!({"state":"closed"}))[0]["version"], 3);
    assert_eq!(
        list(json!({"patientId":patient.id,"taskId":task}))
            .as_array()
            .unwrap()
            .len(),
        3
    );
    assert!(database
        .connection
        .execute("DELETE FROM follow_ups", [])
        .is_err());
}

#[test]
fn observations_preserve_precision_and_authorship() {
    let (_directory, mut database, _key) = test_database();
    let owner = database
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    let psychologist = database
        .insert_user(
            "Psicóloga Teste",
            "psi.teste",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00000"),
        )
        .expect("psychologist");
    let other_psychologist = database
        .insert_user(
            "Outro Profissional",
            "psi.outro",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00001"),
        )
        .expect("other psychologist");
    let patient = database
        .insert_patient(
            &CreatePatientInput {
                full_name: "Paciente Local".into(),
                social_name: None,
                birth_date: Some("1990-01-02".into()),
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: Some(psychologist.id.clone()),
            },
            Some(&psychologist.id),
        )
        .expect("patient");

    let original = database.care_team(&patient.id).unwrap();
    assert_eq!(original, vec![psychologist.id.clone()]);
    database
        .replace_care_team(
            &patient.id,
            &original,
            &[psychologist.id.clone(), other_psychologist.id.clone()],
            &owner.id,
        )
        .unwrap();

    let save = |user: &str, data: serde_json::Value| {
        database.record_observation(user, &patient.id, serde_json::from_value(data).unwrap())
    };
    let id = uuid::Uuid::new_v4();
    let mut item = json!({"action":"measure","requestId":id,"indicator":"Escala","method":"Versão 1","unit":"pontos","value":"2e3","observedOn":"2023-10-05","context":"Exemplo"});
    assert!(save(&psychologist.id, item.clone()).is_err());
    item["value"] = json!("-0.001000");
    save(&psychologist.id, item.clone()).unwrap();
    save(&psychologist.id, item.clone()).unwrap();
    let rows = database
        .observations(&other_psychologist.id, &patient.id, None)
        .unwrap();
    assert_eq!(rows["items"].as_array().unwrap().len(), 1);
    assert_eq!(rows["items"][0]["value"], "-0.001000");
    assert_eq!(rows["items"][0]["own"], false);
    assert!(rows["items"][0].get("requestHash").is_none());
    let cancel = json!({"action":"void","requestId":uuid::Uuid::new_v4(),"voids":id,"reason":"Erro de registro"});
    assert!(save(&other_psychologist.id, cancel.clone()).is_err());
    save(&psychologist.id, cancel.clone()).unwrap();
    assert!(database
        .connection
        .execute("DELETE FROM observations", [])
        .is_err());
    let team = database.care_team(&patient.id).unwrap();
    database
        .replace_care_team(&patient.id, &team, &original, &owner.id)
        .unwrap();
    assert!(database
        .observations(&other_psychologist.id, &patient.id, None)
        .is_err());
    assert_eq!(
        database
            .observations(&psychologist.id, &patient.id, None)
            .unwrap()["items"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
}

#[test]
fn clinical_summary_is_versioned_and_linked() {
    let (_directory, mut database, _key) = test_database();
    let owner = database
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    let psychologist = database
        .insert_user(
            "Psicóloga Teste",
            "psi.teste",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00000"),
        )
        .expect("psychologist");
    let other_psychologist = database
        .insert_user(
            "Outro Profissional",
            "psi.outro",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00001"),
        )
        .expect("other psychologist");
    let patient = database
        .insert_patient(
            &CreatePatientInput {
                full_name: "Paciente Local".into(),
                social_name: None,
                birth_date: Some("1990-01-02".into()),
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: Some(psychologist.id.clone()),
            },
            Some(&psychologist.id),
        )
        .expect("patient");

    let original = database.care_team(&patient.id).unwrap();
    assert_eq!(original, vec![psychologist.id.clone()]);
    database
        .replace_care_team(
            &patient.id,
            &original,
            &[psychologist.id.clone(), other_psychologist.id.clone()],
            &owner.id,
        )
        .unwrap();

    let save = |user: &str, data: serde_json::Value| {
        database.review_summary(user, &patient.id, serde_json::from_value(data).unwrap())
    };
    let read =
        |user: &str, id: Option<&str>| database.care_summary(user, &patient.id, "allergies", id);
    let id = uuid::Uuid::new_v4().to_string();
    let mut data = json!({"requestId":id,"previousId":null,"kind":"allergies","status":"none","source":"Entrevista","review":"Relato inicial","items":[{"substance":"Teste","reaction":"Reação","when":"Data incerta","certainty":"suspected","severity":"unknown"}]});
    assert_eq!(
        read(&psychologist.id, None).unwrap()["entry"],
        serde_json::Value::Null
    );
    assert!(save(&psychologist.id, data.clone()).is_err());
    data["status"] = json!("reported");
    save(&psychologist.id, data.clone()).unwrap();
    save(&psychologist.id, data.clone()).unwrap();
    data["requestId"] = json!(uuid::Uuid::new_v4());
    assert!(save(&other_psychologist.id, data.clone()).is_err());
    data["previousId"] = json!(id);
    data["items"][0]["certainty"] = json!("confirmed");
    save(&other_psychologist.id, data).unwrap();
    assert_eq!(read(&psychologist.id, None).unwrap()["entry"]["version"], 2);
    assert_eq!(
        read(&psychologist.id, Some(&id)).unwrap()["entry"]["items"][0]["certainty"],
        "suspected"
    );
    assert!(database
        .connection
        .execute("DELETE FROM care_summary", [])
        .is_err());
    let team = database.care_team(&patient.id).unwrap();
    database
        .replace_care_team(&patient.id, &team, &original, &owner.id)
        .unwrap();
    assert!(read(&other_psychologist.id, None).is_err());
}

#[test]
fn attendance_aggregates_and_finance_cannot_read_the_agenda() {
    let (_directory, mut database, _key) = test_database();
    let owner = database
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    let psychologist = database
        .insert_user(
            "Psicóloga Teste",
            "psi.teste",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00000"),
        )
        .expect("psychologist");
    let other_psychologist = database
        .insert_user(
            "Outro Profissional",
            "psi.outro",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00001"),
        )
        .expect("other psychologist");
    let patient = database
        .insert_patient(
            &CreatePatientInput {
                full_name: "Paciente Local".into(),
                social_name: None,
                birth_date: Some("1990-01-02".into()),
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: Some(psychologist.id.clone()),
            },
            Some(&psychologist.id),
        )
        .expect("patient");

    let original = database.care_team(&patient.id).unwrap();
    assert_eq!(original, vec![psychologist.id.clone()]);
    database
        .replace_care_team(
            &patient.id,
            &original,
            &[psychologist.id.clone(), other_psychologist.id.clone()],
            &owner.id,
        )
        .unwrap();

    use crate::application::authorization::Principal;
    let actor = |user: &str, role: Role| Principal {
        user_id: user.into(),
        display_name: "Exemplo".into(),
        role,
    };
    let fin = database
        .insert_user("Financeiro", "financeiro", "hash", &Role::Finance, None)
        .unwrap();
    let finance = actor(&fin.id, Role::Finance);
    let local = chrono::Local::now().date_naive().to_string();
    let start = format!("{local}T12:00:00Z");
    let end = format!("{local}T13:00:00Z");
    for person in [&psychologist, &other_psychologist] {
        database
            .insert_appointment(
                &CreateAppointmentInput {
                    patient_id: patient.id.clone(),
                    professional_id: person.id.clone(),
                    starts_at: start.clone(),
                    ends_at: end.clone(),
                    kind: "individual".into(),
                    recurrence_id: None,
                },
                &owner.id,
            )
            .unwrap();
    }
    let admin = actor(&owner.id, Role::Owner);
    assert_eq!(
        database
            .dashboard_report(&admin)
            .unwrap()
            .appointments_today
            .len(),
        2
    );
    let restricted = database.dashboard_report(&finance).unwrap();
    assert!(restricted.appointments_today.is_empty());
    assert_eq!(restricted.active_patients, 0);
    assert!(database.attendance_report(&finance, &start, &end).is_err());
    let report = database.attendance_report(&admin, &start, &end).unwrap();
    assert_eq!(report["items"].as_array().unwrap().len(), 2);
    assert!(!report.to_string().contains(&patient.id));
    assert!(database.attendance_report(&admin, &end, &start).is_err());
    assert_eq!(
        database
            .attendance_report(&admin, &format!("{local}T11:00:00Z"), &start)
            .unwrap()["items"],
        json!([])
    );
    let linked = actor(&other_psychologist.id, Role::Psychologist);
    assert_eq!(
        database.attendance_report(&linked, &start, &end).unwrap()["items"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let both = database.care_team(&patient.id).unwrap();
    database
        .replace_care_team(&patient.id, &both, &original, &owner.id)
        .unwrap();
    assert_eq!(
        database.attendance_report(&linked, &start, &end).unwrap()["items"],
        json!([])
    );
    assert!(database
        .dashboard_report(&linked)
        .unwrap()
        .appointments_today
        .is_empty());
}

#[test]
fn revoking_a_link_blocks_schedule_and_document_operations_even_with_known_ids() {
    let (_directory, mut database, _key) = test_database();
    let owner = database
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    let psychologist = database
        .insert_user(
            "Psicóloga Teste",
            "psi.teste",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00000"),
        )
        .expect("psychologist");
    let other_psychologist = database
        .insert_user(
            "Outro Profissional",
            "psi.outro",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00001"),
        )
        .expect("other psychologist");
    let patient = database
        .insert_patient(
            &CreatePatientInput {
                full_name: "Paciente Local".into(),
                social_name: None,
                birth_date: Some("1990-01-02".into()),
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: Some(psychologist.id.clone()),
            },
            Some(&psychologist.id),
        )
        .expect("patient");

    let original = database.care_team(&patient.id).unwrap();
    assert_eq!(original, vec![psychologist.id.clone()]);
    database
        .replace_care_team(
            &patient.id,
            &original,
            &[psychologist.id.clone(), other_psychologist.id.clone()],
            &owner.id,
        )
        .unwrap();

    let actor = &other_psychologist.id;
    let start = "2026-11-03T12:00:00Z";
    let end = "2026-11-03T13:00:00Z";
    let input = CreateAppointmentInput {
        patient_id: patient.id.clone(),
        professional_id: actor.clone(),
        starts_at: start.into(),
        ends_at: end.into(),
        kind: "individual".into(),
        recurrence_id: None,
    };
    let appointment = database.insert_appointment(&input, actor).unwrap();
    let doc = RegisterDocumentInput {
        patient_id: Some(patient.id.clone()),
        title: "Título confidencial".into(),
        document_type: "report".into(),
        template_version: 1,
        encrypted_path: "test.psd".into(),
        checksum: "test".into(),
    };
    let stored = database.insert_document(&doc, actor).unwrap();
    assert_eq!(
        database.list_appointments(start, end, actor).unwrap().len(),
        1
    );
    assert!(database.document_for_export(&stored.id, actor).is_ok());
    let both = database.care_team(&patient.id).unwrap();
    database
        .replace_care_team(&patient.id, &both, &original, &owner.id)
        .unwrap();
    let update = crate::domain::models::UpdateAppointmentStatusInput {
        status: "confirmed".into(),
        cancellation_reason: None,
        starts_at: None,
        ends_at: None,
        version: appointment.version,
    };
    assert!(database
        .list_appointments(start, end, actor)
        .unwrap()
        .is_empty());
    assert!(database.list_documents(None, actor).unwrap().is_empty());
    assert!(matches!(
        database.insert_appointment(&input, actor),
        Err(AppError::Forbidden)
    ));
    assert!(matches!(
        database.update_appointment_status(&appointment.id, &update, actor),
        Err(AppError::Forbidden)
    ));
    assert!(matches!(
        database.insert_document(&doc, actor),
        Err(AppError::Forbidden)
    ));
    assert!(matches!(
        database.document_for_export(&stored.id, actor),
        Err(AppError::Forbidden)
    ));
    let denied:i64=database.connection.query_row("SELECT COUNT(*) FROM audit_events WHERE actor_id=?1 AND result='denied' AND metadata_json='{}' AND entity_id IS NULL",[actor],|r|r.get(0)).unwrap();
    assert_eq!(denied, 4);
    assert_eq!(
        database.list_appointments(start, end, &owner.id).unwrap()[0].version,
        appointment.version
    );
    assert_eq!(database.list_documents(None, &owner.id).unwrap().len(), 1);
    database
        .update_appointment_status(&appointment.id, &update, &owner.id)
        .unwrap();
    database
        .replace_care_team(&patient.id, &original, &both, &owner.id)
        .unwrap();
    assert_eq!(
        database.list_appointments(start, end, actor).unwrap()[0].status,
        "confirmed"
    );
    assert_eq!(database.list_documents(None, actor).unwrap().len(), 1);
    database.update_user_status(actor, "inactive").unwrap();
    assert!(matches!(
        database.list_appointments(start, end, actor),
        Err(AppError::Forbidden)
    ));
    assert!(matches!(
        database.document_for_export(&stored.id, actor),
        Err(AppError::Forbidden)
    ));
}

#[test]
fn consent_history_requires_team_access() {
    let (_directory, mut database, _key) = test_database();
    let owner = database
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    let psychologist = database
        .insert_user(
            "Psicóloga Teste",
            "psi.teste",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00000"),
        )
        .expect("psychologist");
    let other_psychologist = database
        .insert_user(
            "Outro Profissional",
            "psi.outro",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00001"),
        )
        .expect("other psychologist");
    let patient = database
        .insert_patient(
            &CreatePatientInput {
                full_name: "Paciente Local".into(),
                social_name: None,
                birth_date: Some("1990-01-02".into()),
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: Some(psychologist.id.clone()),
            },
            Some(&psychologist.id),
        )
        .expect("patient");

    let original = database.care_team(&patient.id).unwrap();
    assert_eq!(original, vec![psychologist.id.clone()]);
    database
        .replace_care_team(
            &patient.id,
            &original,
            &[psychologist.id.clone(), other_psychologist.id.clone()],
            &owner.id,
        )
        .unwrap();

    let grant = json!({"requestId":uuid::Uuid::new_v4(),"action":"grant","purpose":"sharing","recipient":"Laboratório","scope":"Laudo","evidence":"Termo AB","decidedOn":"2024-01-02","representative":null,"expiresOn":null});
    let record = |u: &str, v: serde_json::Value| {
        database.record_consent(u, &patient.id, serde_json::from_value(v).unwrap())
    };
    let a = &psychologist.id;
    let b = &other_psychologist.id;
    assert!(record(&owner.id, grant.clone()).is_err());
    record(a, grant.clone()).unwrap();
    record(a, grant.clone()).unwrap();
    let mut revoke = json!({"action":"revoke","requestId":uuid::Uuid::new_v4(),"revokes":grant["requestId"],"representative":null,"evidence":"Pedido AB","decidedOn":"2024-01-01"});
    assert!(record(b, revoke.clone()).is_err());
    revoke["decidedOn"] = json!("2024-01-03");
    record(b, revoke.clone()).unwrap();
    revoke["requestId"] = json!(uuid::Uuid::new_v4());
    assert!(record(b, revoke).is_err());
    let list = database.consents(a, &patient.id, None).unwrap();
    assert_eq!(list["items"].as_array().unwrap().len(), 2);
    assert!(!list.to_string().contains("requestHash"));
    let both = database.care_team(&patient.id).unwrap();
    database
        .replace_care_team(&patient.id, &both, &original, &owner.id)
        .unwrap();
    assert!(database.consents(b, &patient.id, None).is_err());
}

fn linked_pair() -> (
    tempfile::TempDir,
    Database,
    crate::domain::models::UserSummary,
    crate::domain::models::UserSummary,
    crate::domain::models::Patient,
) {
    let (_directory, mut database, _key) = test_database();
    let owner = database
        .insert_user("Responsável", "owner", "hash", &Role::Owner, None)
        .expect("owner");
    let psychologist = database
        .insert_user(
            "Psicóloga Teste",
            "psi.teste",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00000"),
        )
        .expect("psychologist");
    let other_psychologist = database
        .insert_user(
            "Outro Profissional",
            "psi.outro",
            "hash",
            &Role::Psychologist,
            Some("CRP 00/00001"),
        )
        .expect("other psychologist");
    let patient = database
        .insert_patient(
            &CreatePatientInput {
                full_name: "Paciente Local".into(),
                social_name: None,
                birth_date: Some("1990-01-02".into()),
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: Some(psychologist.id.clone()),
            },
            Some(&psychologist.id),
        )
        .expect("patient");

    let original = database.care_team(&patient.id).unwrap();
    assert_eq!(original, vec![psychologist.id.clone()]);
    database
        .replace_care_team(
            &patient.id,
            &original,
            &[psychologist.id.clone(), other_psychologist.id.clone()],
            &owner.id,
        )
        .unwrap();

    (
        _directory,
        database,
        psychologist,
        other_psychologist,
        patient,
    )
}

#[test]
fn referrals_require_assignee_acceptance_and_reply() {
    let (_directory, database, psychologist, other_psychologist, patient) = linked_pair();
    let task = uuid::Uuid::new_v4();
    let update = uuid::Uuid::new_v4();
    let close = uuid::Uuid::new_v4();
    let save = |actor: &str, input: serde_json::Value| {
        database.change_follow_up(actor, &patient.id, serde_json::from_value(input).unwrap())
    };
    let list = |q: serde_json::Value| {
        database
            .follow_ups(&psychologist.id, serde_json::from_value(q).unwrap())
            .unwrap()["items"]
            .clone()
    };

    let a = &psychologist.id;
    let b = &other_psychologist.id;
    let mut create = json!({"action":"create","requestId":task,"description":"Avaliação","kind":"referral","assigneeId":b,"dueDate":"2027-01-20"});
    assert!(save(a, create.clone()).is_err());
    create["destination"] = json!("Clínica externa");
    save(a, create).unwrap();
    let accept =
        json!({"action":"accept","requestId":update,"previousId":task,"progress":"Assumo o caso"});
    assert!(save(a, accept.clone()).is_err());
    save(b, accept.clone()).unwrap();
    save(b, accept).unwrap();
    assert_eq!(list(json!({}))[0]["accepted"], true);
    let change = uuid::Uuid::new_v4();
    save(a,json!({"action":"update","previousId":update,"requestId":change,"assigneeId":a,"progress":"Troca de responsável","dueDate":"2027-01-22"})).unwrap();
    assert_eq!(list(json!({}))[0]["accepted"], false);
    let mut done = json!({"action":"done","requestId":close,"previousId":change,"progress":"Retorno","reply":{"source":"Clínica","receivedOn":"2025-01-01","continuity":"Rever plano"}});
    assert!(save(a, done.clone()).is_err());
    let second = uuid::Uuid::new_v4();
    save(
        a,
        json!({"action":"accept","requestId":second,"previousId":change,"progress":"Confirmado"}),
    )
    .unwrap();
    done["previousId"] = json!(second);
    save(a, done).unwrap();
    assert_eq!(
        list(json!({"state":"closed"}))[0]["reply"]["source"],
        "Clínica"
    );
}

#[test]
fn exams_require_ordered_receipt_review_and_communication() {
    let (_directory, database, psychologist, other_psychologist, patient) = linked_pair();
    let save = |actor: &str, input: serde_json::Value| {
        database.change_follow_up(actor, &patient.id, serde_json::from_value(input).unwrap())
    };
    let list = |q: serde_json::Value| {
        database
            .follow_ups(&psychologist.id, serde_json::from_value(q).unwrap())
            .unwrap()["items"]
            .clone()
    };

    let a = &psychologist.id;
    let b = &other_psychologist.id;

    let fixture: serde_json::Value = serde_json::from_str(include_str!(
        "../../../api/src/clinic/fixtures/exam-v3.json"
    ))
    .unwrap();
    let mut create = fixture[0]["input"].clone();
    create["assigneeId"] = json!(a);
    save(b, create.clone()).unwrap();
    let receive = fixture[1]["input"].clone();
    let review = fixture[2]["input"].clone();
    let done = fixture[6]["input"].clone();
    let mut early = review.clone();
    early["previousId"] = create["requestId"].clone();
    assert!(save(a, early).is_err());
    assert!(save(b, receive.clone()).is_err());
    save(a, receive.clone()).unwrap();
    save(a, receive).unwrap();
    assert!(save(b, review.clone()).is_err());
    let mut early = review.clone();
    early["reviewedOn"] = json!("2024-12-29");
    assert!(save(a, early).is_err());
    save(a, review).unwrap();
    save(a, fixture[3]["input"].clone()).unwrap();
    assert!(list(json!({}))[0]["exam"]["review"].is_null());
    let mut premature = done.clone();
    premature["previousId"] = fixture[3]["input"]["requestId"].clone();
    assert!(save(a, premature).is_err());
    save(a, fixture[4]["input"].clone()).unwrap();
    let attempt = fixture[5]["input"].clone();
    assert!(save(b, attempt.clone()).is_err());
    let mut invalid = attempt.clone();
    invalid["attempt"]["nextOn"] = json!("2024-12-30");
    assert!(save(a, invalid).is_err());
    save(a, attempt.clone()).unwrap();
    save(a, attempt).unwrap();
    assert_eq!(list(json!({}))[0]["exam"]["attemptCount"], 1);
    let mut early = done.clone();
    early["communication"]["communicatedOn"] = json!("2024-12-29");
    assert!(save(a, early).is_err());
    save(a, done).unwrap();
    let closed = list(json!({"state":"closed"}));
    assert_eq!(closed[0]["exam"]["review"]["plan"], "Plano atualizado");
    assert_eq!(closed[0]["exam"]["communication"]["recipient"], "Paciente");
}

#[test]
fn care_goals_keep_the_last_review_when_reassigned() {
    let (_directory, database, psychologist, other_psychologist, patient) = linked_pair();
    let save = |actor: &str, input: serde_json::Value| {
        database.change_follow_up(actor, &patient.id, serde_json::from_value(input).unwrap())
    };
    let list = |q: serde_json::Value| {
        database
            .follow_ups(&psychologist.id, serde_json::from_value(q).unwrap())
            .unwrap()["items"]
            .clone()
    };

    let a = &psychologist.id;
    let b = &other_psychologist.id;

    let rows: serde_json::Value = serde_json::from_str(include_str!(
        "../../../api/src/clinic/fixtures/goal-v3.json"
    ))
    .unwrap();
    let mut create = rows[0]["input"].clone();
    create["assigneeId"] = json!(a);
    let mut invalid = create.clone();
    invalid["dueDate"] = json!("2024-10-01");
    assert!(save(a, invalid).is_err());
    save(b, create).unwrap();
    let assess = rows[1]["input"].clone();
    assert!(save(b, assess.clone()).is_err());
    save(a, assess.clone()).unwrap();
    save(a, assess).unwrap();
    let mut update = rows[2]["input"].clone();
    update["assigneeId"] = json!(b);
    save(a, update).unwrap();
    let active = list(json!({}));
    assert_eq!(active[0]["reviewCount"], 1);
    assert_eq!(active[0]["nextSteps"], "Ajustar o horário com o grupo");
    let done = rows[3]["input"].clone();
    assert!(save(a, done.clone()).is_err());
    let mut early = done.clone();
    early["assessment"]["assessedOn"] = json!("2024-11-30");
    assert!(save(b, early).is_err());
    save(b, done).unwrap();
    let closed = list(json!({"state":"closed"}));
    assert_eq!(closed[0]["reviewCount"], 2);
    assert_eq!(closed[0]["assessment"]["outcome"], "achieved");
}

#[test]
fn group_session_is_atomic_and_keeps_notes_separate() {
    let (_directory, mut db, a, b, first) = linked_pair();
    let second = db
        .insert_patient(
            &CreatePatientInput {
                full_name: "Segunda Pessoa".into(),
                social_name: None,
                birth_date: None,
                email: None,
                phone: None,
                guardian_name: None,
                guardian_phone: None,
                professional_id: Some(a.id.clone()),
            },
            Some(&a.id),
        )
        .unwrap();
    let input = json!({"requestId":uuid::Uuid::new_v4(),"heldOn":"2025-02-01","duration":50,"series":"Grupo semanal","objective":"Objetivo comum","intervention":"Atividade coletiva","plan":"Seguimento","participants":[{"patientId":first.id,"note":"Primeira evolução exclusiva"},{"patientId":second.id,"note":"Segunda evolução exclusiva"}]});
    let save = |user: &str, v: serde_json::Value| {
        db.record_group(user, serde_json::from_value(v).unwrap())
    };
    assert!(save(&b.id, input.clone()).is_err());
    let mut duplicate = input.clone();
    duplicate["participants"][1]["patientId"] = json!(first.id);
    assert!(save(&a.id, duplicate).is_err());
    db.connection.execute_batch("CREATE TEMP TRIGGER fail_session BEFORE INSERT ON group_sessions BEGIN SELECT RAISE(ABORT,'test'); END;").unwrap();
    assert!(save(&a.id, input.clone()).is_err());
    assert!(db.list_clinical_records(&first.id).unwrap().is_empty());
    db.connection
        .execute_batch("DROP TRIGGER fail_session;")
        .unwrap();
    save(&a.id, input.clone()).unwrap();
    save(&a.id, input.clone()).unwrap();
    let mut changed = input.clone();
    changed["plan"] = json!("Outro plano");
    assert!(save(&a.id, changed).is_err());
    let entries = db.list_clinical_records(&first.id).unwrap();
    assert_eq!(entries.len(), 1);
    assert!(entries[0].body.contains("Primeira evolução"));
    for text in [
        "Segunda evolução",
        "Atividade coletiva",
        "Grupo semanal",
        &second.id,
    ] {
        assert!(!entries[0].body.contains(text));
    }
    let session = input["requestId"].as_str().unwrap();
    let correction = json!({"requestId":uuid::Uuid::new_v4(),"expectedVersion":0,"reason":"Registro incompleto","body":"Complemento coletivo confidencial"});
    let amend = |user: &str, v: serde_json::Value| {
        db.amend_group(user, session, serde_json::from_value(v).unwrap())
    };
    assert!(amend(&b.id, correction.clone()).is_err());
    assert!(db.group_amendments(&b.id, session, None).is_err());
    for _ in 0..2 {
        assert_eq!(amend(&a.id, correction.clone()).unwrap()["version"], 1);
    }
    let mut changed = correction.clone();
    changed["body"] = json!("Texto alterado");
    assert!(amend(&a.id, changed.clone()).is_err());
    changed["requestId"] = json!(uuid::Uuid::new_v4());
    assert!(amend(&a.id, changed.clone()).is_err());
    changed["expectedVersion"] = json!(1);
    amend(&a.id, changed).unwrap();
    assert_eq!(db.groups(&a.id, None).unwrap()["items"][0]["revision"], 2);
    let page = db.group_amendments(&a.id, session, Some(2)).unwrap();
    assert_eq!(page["items"][0]["body"], correction["body"]);
    assert!(!page.to_string().contains("requestHash"));
    assert!(db
        .connection
        .execute("UPDATE group_amendments SET snapshot='{}'", [])
        .is_err());
    assert!(db
        .connection
        .execute("DELETE FROM group_amendments", [])
        .is_err());
    let payload = crate::infrastructure::clinic_transfer::encode(
        &db.connection,
        _directory.path(),
        &[0x42; 32],
    )
    .unwrap();
    let transfer = String::from_utf8(payload).unwrap();
    assert!(!transfer.contains("Complemento coletivo"));
    assert!(
        transfer.contains("Primeira evolução exclusiva")
            && transfer.contains("Segunda evolução exclusiva")
    );
    assert!(!transfer.contains("Atividade coletiva") && !transfer.contains("Grupo semanal"));
    let shared = db.groups(&a.id, None).unwrap();
    assert_eq!(shared["items"][0]["members"].as_array().unwrap().len(), 2);
    assert!(!shared.to_string().contains("exclusiva"));
    assert_eq!(db.groups(&b.id, None).unwrap()["items"], json!([]));
    assert!(db
        .connection
        .execute("DELETE FROM group_sessions", [])
        .is_err());
    db.connection
        .execute(
            "DELETE FROM patient_professionals WHERE patient_id=?1",
            [&second.id],
        )
        .unwrap();
    assert_eq!(db.groups(&a.id, None).unwrap()["items"], json!([]));
    assert!(db.group_amendments(&a.id, session, None).is_err());
    assert!(amend(&a.id, correction).is_err());
    assert!(save(&a.id, input).is_err());
}

#[test]
fn nutrition_plan_requires_profile_and_preserves_meals() {
    let (_dir, db, a, _, patient) = linked_pair();
    let plan: serde_json::Value = serde_json::from_str(include_str!(
        "../../../api/src/clinic/fixtures/nutrition.json"
    ))
    .unwrap();
    let id = uuid::Uuid::new_v4();
    let draft = json!({"requestId":id,"action":"draft","draft":{"title":"Plano alimentar","requester":"Solicitante","recipient":"Paciente","purpose":"Finalidade fictícia","place":"Local","body":"Orientações de teste para o retorno.","nutrition":plan}});
    let save = |input| db.change_report(&patient.id, &a.id, serde_json::from_value(input).unwrap());
    let profile = |v: &str| {
        db.connection
            .execute(
                "UPDATE users SET professional_registration=?1 WHERE id=?2",
                rusqlite::params![v, a.id],
            )
            .unwrap()
    };
    profile("Psicologia · CRN-3 00000");
    assert!(save(draft.clone()).is_err());
    profile("Nutrição · CRN fictício");
    assert!(save(draft.clone()).is_err());
    profile("Nutrição · CRN-3 00000");
    for (k, value) in [
        ("meals", json!([])),
        ("time", json!("24:00")),
        ("macros", json!("")),
    ] {
        let mut invalid = draft.clone();
        invalid["draft"]["nutrition"][k] = value;
        assert!(save(invalid).is_err());
    }
    save(draft.clone()).unwrap();
    save(draft).unwrap();
    let review = uuid::Uuid::new_v4();
    save(json!({"action":"review","previousId":id,"requestId":review,"confirmed":true})).unwrap();
    let printed = db
        .print_report(&patient.id, &a.id, &review.to_string())
        .unwrap();
    assert_eq!(printed["draft"]["nutrition"], plan);
    assert!(db.list_clinical_records(&patient.id).unwrap().is_empty());
}

#[test]
fn medical_report_checks_grant_at_review_and_print() {
    let (_dir, db, a, _, patient) = linked_pair();
    db.connection
        .execute(
            "UPDATE users SET professional_registration='Medicina · CRM-SP 00000' WHERE id=?1",
            [&a.id],
        )
        .unwrap();
    let draft: serde_json::Value = serde_json::from_str(include_str!(
        "../../../api/src/clinic/fixtures/medical.json"
    ))
    .unwrap();
    let save = |input| db.change_report(&patient.id, &a.id, serde_json::from_value(input).unwrap());
    let decide =
        |input| db.record_consent(&a.id, &patient.id, serde_json::from_value(input).unwrap());
    let id = uuid::Uuid::new_v4();
    let start = json!({"action":"draft","requestId":id,"draft":draft});
    let grant = draft["medical"]["diagnosis"]["consentId"].clone();
    assert!(save(start.clone()).is_err());
    decide(json!({"action":"grant","decidedOn":"2025-03-06","requestId":grant,"purpose":"diagnosis","recipient":draft["recipient"],"scope":draft["purpose"],"evidence":"Termo de teste"})).unwrap();
    let mut changed = start.clone();
    changed["draft"]["recipient"] = json!("Destinatário diferente");
    assert!(save(changed).is_err());
    save(start.clone()).unwrap();
    let review = uuid::Uuid::new_v4();
    let next = json!({"action":"review","requestId":review,"previousId":id,"confirmed":true});
    save(next).unwrap();
    let print = || db.print_report(&patient.id, &a.id, &review.to_string());
    assert_eq!(print().unwrap()["draft"], draft);
    let mut second = start.clone();
    second["requestId"] = json!(uuid::Uuid::new_v4());
    save(second.clone()).unwrap();
    decide(json!({"action":"revoke","requestId":uuid::Uuid::new_v4(),"revokes":grant,"decidedOn":"2025-03-07","evidence":"Documento de teste"})).unwrap();
    assert!(print().is_err());
    assert!(save(json!({"action":"review","requestId":uuid::Uuid::new_v4(),"previousId":second["requestId"],"confirmed":true})).is_err());
}

#[test]
fn patient_audit_is_scoped_paginated_and_excludes_notes() {
    let (_dir, db, a, _, patient) = linked_pair();
    let other = uuid::Uuid::new_v4().to_string();
    db.add_restricted_note(&patient.id, &a.id, "Narrativa reservada de teste", None)
        .unwrap();
    db.restricted_notes(&patient.id, &a.id).unwrap();
    for _ in 0..25 {
        db.insert_audit_event(
            Some(&a.id),
            "followup.listed",
            "patient",
            None,
            "success",
            &json!({"patientIds":[patient.id]}),
        )
        .unwrap();
    }
    db.insert_audit_event(
        Some(&a.id),
        "clinical_records.access",
        "patient",
        Some(&other),
        "denied",
        &json!({}),
    )
    .unwrap();
    assert!(db
        .list_local_audit_events(None, None, Some("inválido"))
        .is_err());
    let first = db
        .list_local_audit_events(None, None, Some(&patient.id))
        .unwrap();
    assert_eq!(first.items.len(), 25);
    let older = db
        .list_local_audit_events(first.next_cursor.as_deref(), None, Some(&patient.id))
        .unwrap();
    assert!(older
        .items
        .iter()
        .any(|item| item.action == "restricted.created"));
    assert!(older
        .items
        .iter()
        .any(|item| item.action == "restricted.listed"));
    let text = serde_json::to_string(&older).unwrap();
    assert!(!text.contains("Narrativa") && !text.contains(&patient.id));
    assert!(db
        .list_local_audit_events(None, Some("denied"), Some(&patient.id))
        .unwrap()
        .items
        .is_empty());
    assert_eq!(
        db.list_local_audit_events(None, Some("denied"), Some(&other))
            .unwrap()
            .items
            .len(),
        1
    );
}

#[test]
fn specialty_reports_follow_the_current_discipline() {
    let (_dir, db, a, _, patient) = linked_pair();
    for (area, other) in [
        ("Farmácia", "Fisioterapia"),
        ("Fisioterapia", "Farmácia"),
        ("Fisioterapia", "Terapia ocupacional"),
        ("Terapia ocupacional", "Fisioterapia"),
    ] {
        db.connection
            .execute(
                "UPDATE users SET professional_registration=?1 WHERE id=?2",
                rusqlite::params![format!("{area} · Registro fictício"), a.id],
            )
            .unwrap();
        let save = |specialty: &str| {
            let title = if specialty == "Farmácia" {
                "Relatório farmacêutico".to_string()
            } else {
                format!("Relatório de {specialty}")
            };
            let input = json!({"requestId":uuid::Uuid::new_v4(),"action":"draft","draft":{
              "title":title,"requester":"Solicitante","recipient":"Paciente",
              "purpose":"Continuidade do cuidado","place":"Local","body":"Evolução funcional de teste."}});
            db.change_report(&patient.id, &a.id, serde_json::from_value(input).unwrap())
        };
        assert!(save(other).is_err());
        save(area).unwrap();
    }
}

#[test]
fn nursing_profile_preserves_identity_and_limits_template_headings() {
    let (_dir, db, user, other, patient) = linked_pair();
    let owner = db
        .list_users()
        .unwrap()
        .into_iter()
        .find(|u| matches!(u.role, Role::Owner))
        .unwrap();
    let legacy = "Enfermagem · Coren fictício";
    let nurse = "Enfermagem (enfermeiro)";
    let tech = "Enfermagem (técnico)";
    db.connection
        .execute(
            "UPDATE users SET professional_registration=?1 WHERE id=?2",
            rusqlite::params![legacy, user.id],
        )
        .unwrap();
    let save = |title: &str| {
        db.insert_clinical_record(
            &patient.id,
            &user.id,
            None,
            &format!("{title}\n\nRegistro fictício"),
            None,
        )
    };
    assert!(save("Processo de enfermagem").is_err());
    assert!(db
        .set_nursing_category(&other.id, &user.id, legacy, nurse)
        .is_err());
    assert!(db
        .set_nursing_category(&owner.id, &other.id, legacy, nurse)
        .is_err());
    db.set_nursing_category(&owner.id, &user.id, legacy, nurse)
        .unwrap();
    save("Consulta de enfermagem").unwrap();
    assert!(db
        .set_nursing_category(&owner.id, &user.id, legacy, tech)
        .is_err());
    db.set_nursing_category(
        &owner.id,
        &user.id,
        "Enfermagem (enfermeiro) · Coren fictício",
        tech,
    )
    .unwrap();
    assert!(save("Evolução de enfermagem").is_err());
    save("Checagem de cuidados sob supervisão").unwrap();
    let count: i64 = db
        .connection
        .query_row(
            "SELECT count(*) FROM audit_events
         WHERE action='user.nursing_category' AND metadata_json NOT LIKE '%Coren%'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(count, 2);
    assert_eq!(db.list_clinical_records(&patient.id).unwrap().len(), 2);
}

#[test]
fn nursing_category_rolls_back_when_auditing_fails() {
    let (_dir, db, user, _, _) = linked_pair();
    let owner = db
        .list_users()
        .unwrap()
        .into_iter()
        .find(|u| matches!(u.role, Role::Owner))
        .unwrap();
    let original = "Enfermagem · Coren de teste";
    db.connection
        .execute(
            "UPDATE users SET professional_registration=?1 WHERE id=?2",
            rusqlite::params![original, user.id],
        )
        .unwrap();
    db.connection
        .execute_batch(
            "CREATE TEMP TRIGGER fail_category_audit BEFORE INSERT ON audit_events
      WHEN NEW.action='user.nursing_category' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END;",
        )
        .unwrap();
    assert!(db
        .set_nursing_category(&owner.id, &user.id, original, "Enfermagem (auxiliar)")
        .is_err());
    let current = db
        .list_users()
        .unwrap()
        .into_iter()
        .find(|u| u.id == user.id)
        .unwrap();
    assert_eq!(current.professional_registration.as_deref(), Some(original));
}

#[test]
fn custom_local_roles_limit_shared_access_and_retire_mobile_pairing() {
    use crate::infrastructure::database::local_roles::{Level, LocalRole, Policy};
    let (_dir, db, _) = test_database();
    crate::sync::initialize_connection(&db.connection).unwrap();
    let owner = db
        .insert_user("Titular", "owner", "hash", &Role::Owner, None)
        .unwrap()
        .id;
    let first = db
        .insert_user("Recepção A", "rec_a", "hash", &Role::Receptionist, None)
        .unwrap()
        .id;
    let second = db
        .insert_user("Recepção B", "rec_b", "hash", &Role::Receptionist, None)
        .unwrap()
        .id;
    db.connection.execute("INSERT INTO sync_config(id,endpoint,clinic_id,device_id,trusted_server_public_key,enabled,updated_at,target_device_id,peer_signing_key_fingerprint,key_id,recipient_user_id,recipient_scope) VALUES(1,'url','clinic','desk','key',1,'now','mobile','fingerprint','key-id',?,'scope')",[&first]).unwrap();
    let mut role = LocalRole {
        departure: None,
        id: None,
        base: Role::Receptionist,
        name: "Consulta da agenda".into(),
        version: 0,
        policy: Policy {
            patients: Level::None,
            schedule: Level::Read,
            finance: Level::None,
            records: Level::None,
            documents: Level::None,
        },
        members: vec![first.clone(), second.clone()],
    };
    assert!(matches!(
        db.save_local_role(&first, role.clone()),
        Err(AppError::Forbidden)
    ));
    role.policy.records = Level::Read;
    assert!(matches!(
        db.save_local_role(&owner, role.clone()),
        Err(AppError::Forbidden)
    ));
    role.policy.records = Level::None;
    role.members.push(owner.clone());
    assert!(db.save_local_role(&owner, role.clone()).is_err());
    assert!(db.list_local_roles(&owner).unwrap().is_empty());
    role.members.pop();
    assert_eq!(db.save_local_role(&owner, role.clone()).unwrap().len(), 2);
    assert_eq!(
        db.connection
            .query_row(
                "SELECT count(*) FROM retired_sync_pairs WHERE target='mobile'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
        1
    );
    role.name = "Outra equipe".into();
    assert!(db.save_local_role(&owner, role).is_err());
    for user in [&first, &second] {
        db.check_local_access(user, "schedule", false).unwrap();
        for (module, write) in [
            ("schedule", true),
            ("patients", false),
            ("documents", false),
            ("records", false),
            ("other", false),
            ("directory", false),
        ] {
            assert!(matches!(
                db.check_local_access(user, module, write),
                Err(AppError::Forbidden)
            ));
        }
    }
    let old = db.list_local_roles(&owner).unwrap().remove(0);
    let mut updated = old.clone();
    updated.policy.schedule = Level::Write;
    let removed = updated.members.pop().unwrap();
    assert!(matches!(
        db.save_local_role(&owner, updated.clone()),
        Err(AppError::Validation(_))
    ));
    updated.departure = Some(crate::infrastructure::database::local_roles::Departure::Restore);
    db.connection.execute_batch("CREATE TEMP TRIGGER reject_role_audit BEFORE INSERT ON audit_events WHEN NEW.action='local_role.saved' BEGIN SELECT RAISE(ABORT,'test'); END;").unwrap();
    assert!(db.save_local_role(&owner, updated.clone()).is_err());
    assert!(db.local_access(&removed).unwrap().is_some());
    assert!(matches!(
        db.check_local_access(&updated.members[0], "schedule", true),
        Err(AppError::Forbidden)
    ));
    db.connection
        .execute_batch("DROP TRIGGER reject_role_audit")
        .unwrap();
    db.save_local_role(&owner, updated.clone()).unwrap();
    assert!(db.local_access(&removed).unwrap().is_none());
    assert!(matches!(
        db.save_local_role(&owner, old),
        Err(AppError::Conflict(_))
    ));
    db.check_local_access(&updated.members[0], "schedule", true)
        .unwrap();
    assert_eq!(db.connection.query_row("SELECT count(*) FROM audit_events WHERE action='local_role.saved' AND metadata_json NOT LIKE '%Consulta da agenda%'",[],|r|r.get::<_,i64>(0)).unwrap(),2);
    db.update_user_status(&first, "inactive").unwrap();
    assert!(db.check_local_access(&first, "schedule", false).is_err());
}

#[test]
fn provisioning_a_restricted_account_is_atomic_and_checks_the_reviewed_version() {
    use crate::domain::models::CreateUserInput;
    let (_dir, db, _) = test_database();
    let owner = db
        .insert_user("Titular", "owner", "hash", &Role::Owner, None)
        .unwrap();
    let admin = db
        .insert_user("Admin", "admin", "hash", &Role::Admin, None)
        .unwrap();
    db.save_local_role(&owner.id,serde_json::from_value(json!({"name":"Conferência","base":"finance","version":0,"members":[],"policy":{"patients":"none","schedule":"none","finance":"read","records":"none","documents":"none"}})).unwrap()).unwrap();
    let role = db.list_local_roles(&owner.id).unwrap().remove(0);
    let input:CreateUserInput=serde_json::from_value(json!({"displayName":"Pessoa","username":"pessoa","password":"exemplo","role":"finance","localRole":{"id":role.id,"version":1}})).unwrap();
    let create =
        |actor: &str, login: &str| db.create_managed_user(actor, "Pessoa", login, "hash", &input);
    assert!(matches!(
        create(&admin.id, "pessoa"),
        Err(AppError::Forbidden)
    ));
    let account = create(&owner.id, "pessoa").unwrap();
    db.check_local_access(&account.id, "finance", false)
        .unwrap();
    assert!(matches!(
        db.check_local_access(&account.id, "finance", true),
        Err(AppError::Forbidden)
    ));
    assert!(matches!(
        create(&owner.id, "segunda"),
        Err(AppError::Conflict(_))
    ));
    assert!(db.find_user_credential("segunda").unwrap().is_none());
    assert_eq!(db.list_local_roles(&owner.id).unwrap()[0].version, 2);
}

#[test]
fn role_transfer_moves_multiple_accounts_without_restoring_default_access() {
    use crate::infrastructure::database::local_roles::{Departure, LocalRole};
    let (_dir, db, _) = test_database();
    let owner = db
        .insert_user("Titular", "owner", "hash", &Role::Owner, None)
        .unwrap()
        .id;
    let members: Vec<_> = ["rec1", "rec2", "rec3"]
        .iter()
        .map(|login| {
            db.insert_user("Recepção", login, "hash", &Role::Receptionist, None)
                .unwrap()
                .id
        })
        .collect();
    let new_role = |name: &str, base: &str, assigned: &[String]| -> LocalRole {
        serde_json::from_value(json!({"name":name,"base":base,"version":0,"members":assigned,
 "policy":{"patients":"none","schedule":if name=="Origem"{"write"}else{"read"},"finance":"none","records":"none","documents":"none"}})).unwrap()
    };
    db.save_local_role(&owner, new_role("Origem", "receptionist", &members))
        .unwrap();
    db.save_local_role(&owner, new_role("Destino", "receptionist", &[]))
        .unwrap();
    db.save_local_role(&owner, new_role("Clínico", "psychologist", &[]))
        .unwrap();
    let lookup = |name: &str| {
        db.list_local_roles(&owner)
            .unwrap()
            .into_iter()
            .find(|r| r.name == name)
            .unwrap()
    };
    let old = lookup("Origem");
    let dest = lookup("Destino");
    let mut draft = old.clone();
    draft.members = vec![members[2].clone()];
    let transfer = |target: &LocalRole, version: i64| {
        let mut input = draft.clone();
        input.departure = Some(Departure::Transfer {
            id: target.id.clone().unwrap(),
            version,
        });
        db.save_local_role(&owner, input)
    };
    for invalid in [&old, &lookup("Clínico")] {
        assert!(matches!(transfer(invalid, 1), Err(AppError::Conflict(_))));
    }
    assert!(matches!(transfer(&dest, 2), Err(AppError::Conflict(_))));
    db.connection.execute_batch("CREATE TEMP TRIGGER reject_transfer BEFORE INSERT ON audit_events WHEN NEW.action='local_role.transferred' BEGIN SELECT RAISE(ABORT,'test'); END;").unwrap();
    assert!(matches!(transfer(&dest, 1), Err(AppError::Database(_))));
    assert_eq!(lookup("Origem").members, old.members);
    assert_eq!(lookup("Destino").version, 1);
    db.connection
        .execute_batch("DROP TRIGGER reject_transfer")
        .unwrap();
    let affected = transfer(&dest, 1).unwrap();
    assert!(members.iter().all(|id| affected.contains(id)));
    for member in &members[..2] {
        db.check_local_access(member, "schedule", false).unwrap();
        assert!(matches!(
            db.check_local_access(member, "schedule", true),
            Err(AppError::Forbidden)
        ));
        assert!(matches!(
            db.check_local_access(member, "patients", false),
            Err(AppError::Forbidden)
        ));
    }
    db.check_local_access(&members[2], "schedule", true)
        .unwrap();
    assert_eq!(lookup("Destino").members.len(), 2);
    assert_eq!(lookup("Origem").version, 2);
    assert_eq!(lookup("Destino").version, 2);
    assert!(matches!(
        db.save_local_role(&owner, dest),
        Err(AppError::Conflict(_))
    ));
    assert_eq!(db.connection.query_row("SELECT count(*) FROM audit_events WHERE action='local_role.transferred' AND json_array_length(metadata_json,'$.members')=2",[],|r|r.get::<_,i64>(0)).unwrap(),1);
}

#[test]
fn due_and_unavailable_filters_run_before_follow_up_pagination() {
    let (_dir, db, actor, other, patient) = linked_pair();
    for i in 0..103 {
        let (assignee, due) = match i {
            0..=50 => (&actor.id, "2027-02-01"),
            51 => (&other.id, "2027-01-31"),
            _ => (&other.id, "2027-02-02"),
        };
        db.change_follow_up(&actor.id,&patient.id,serde_json::from_value(json!({"action":"create","requestId":uuid::Uuid::new_v4(),"description":"Contato de teste","kind":"return","assigneeId":assignee,"dueDate":due})).unwrap()).unwrap();
    }
    db.update_user_status(&other.id, "inactive").unwrap();
    let page = |after: serde_json::Value| {
        db.follow_ups(&actor.id,serde_json::from_value(json!({"dueFrom":"2027-02-01","dueTo":"2027-02-02","unavailable":"true","after":after})).unwrap()).unwrap()
    };
    let first = page(serde_json::Value::Null);
    let entries = first["items"].as_array().unwrap();
    assert_eq!(entries.len(), 50);
    assert_eq!(first["next"], entries[49]["id"]);
    assert!(entries
        .iter()
        .all(|item| item["available"] == false && item["dueDate"] == "2027-02-02"));
    let last = page(first["next"].clone());
    assert_eq!(last["items"].as_array().unwrap().len(), 1);
    assert!(last["next"].is_null());
    assert!(!entries
        .iter()
        .any(|item| item["id"] == last["items"][0]["id"]));
}
