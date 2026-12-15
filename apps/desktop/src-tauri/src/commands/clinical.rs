use serde_json::json;
use tauri::State;

use crate::{
    application::{
        audit,
        authorization::{require, Permission},
        validation,
    },
    commands::authenticate,
    domain::models::{ClinicalRecord, CreateClinicalAmendmentInput, CreateClinicalRecordInput},
    error::{AppError, CommandError, CommandResult},
    state::AppState,
};

fn authorize_patient(
    db: &crate::infrastructure::database::Database,
    user_id: &str,
    patient_id: &str,
) -> Result<(), CommandError> {
    if db
        .professional_can_access_patient(user_id, patient_id)
        .map_err(CommandError::from)?
    {
        Ok(())
    } else {
        if let Ok(id) = uuid::Uuid::parse_str(patient_id) {
            db.insert_audit_event(
                Some(user_id),
                "clinical_records.access",
                "patient",
                Some(&id.to_string()),
                "denied",
                &json!({}),
            )
            .map_err(CommandError::from)?;
        }
        Err(AppError::Forbidden.into())
    }
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_clinical_records(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
) -> CommandResult<Vec<ClinicalRecord>> {
    let principal = authenticate(&state, &session_token).map_err(CommandError::from)?;
    require(&principal, Permission::ReadClinicalRecords).map_err(CommandError::from)?;
    let db = state
        .database
        .lock()
        .map_err(|_| CommandError::from(AppError::Internal("database lock poisoned".into())))?;
    authorize_patient(&db, &principal.user_id, &patient_id)?;
    let records = db
        .list_clinical_records(&patient_id)
        .map_err(CommandError::from)?;
    audit::record(
        &db,
        Some(&principal),
        "clinical_records.read",
        "patient",
        Some(&patient_id),
        "success",
        json!({"count":records.len()}),
    )
    .map_err(CommandError::from)?;
    Ok(records)
}

#[tauri::command(rename_all = "camelCase")]
pub fn create_clinical_record(
    state: State<'_, AppState>,
    session_token: String,
    input: CreateClinicalRecordInput,
) -> CommandResult<ClinicalRecord> {
    let principal = authenticate(&state, &session_token).map_err(CommandError::from)?;
    require(&principal, Permission::WriteClinicalRecords).map_err(CommandError::from)?;
    let body = validation::required_text(&input.body, "Registro clínico", 3, 100_000)
        .map_err(CommandError::from)?;
    let db = state
        .database
        .lock()
        .map_err(|_| CommandError::from(AppError::Internal("database lock poisoned".into())))?;
    authorize_patient(&db, &principal.user_id, &input.patient_id)?;
    if let Some(appointment_id) = input.appointment_id.as_deref() {
        let appointment = db
            .find_appointment(appointment_id)
            .map_err(CommandError::from)?
            .ok_or_else(|| CommandError::from(AppError::NotFound))?;
        if appointment.patient_id != input.patient_id
            || appointment.professional_id != principal.user_id
        {
            return Err(AppError::Forbidden.into());
        }
    }
    let record = db
        .insert_clinical_record(
            &input.patient_id,
            &principal.user_id,
            input.appointment_id.as_deref(),
            &body,
            None,
        )
        .map_err(CommandError::from)?;
    audit::record(
        &db,
        Some(&principal),
        "clinical_record.created",
        "clinical_record",
        Some(&record.id),
        "success",
        json!({"patientId":input.patient_id}),
    )
    .map_err(CommandError::from)?;
    Ok(record)
}

#[tauri::command(rename_all = "camelCase")]
pub fn create_clinical_amendment(
    state: State<'_, AppState>,
    session_token: String,
    record_id: String,
    input: CreateClinicalAmendmentInput,
) -> CommandResult<ClinicalRecord> {
    let principal = authenticate(&state, &session_token).map_err(CommandError::from)?;
    require(&principal, Permission::WriteClinicalRecords).map_err(CommandError::from)?;
    let body =
        validation::required_text(&input.body, "Adendo", 3, 100_000).map_err(CommandError::from)?;
    let db = state
        .database
        .lock()
        .map_err(|_| CommandError::from(AppError::Internal("database lock poisoned".into())))?;
    let original = db
        .find_clinical_record(&record_id)
        .map_err(CommandError::from)?
        .ok_or_else(|| CommandError::from(AppError::NotFound))?;
    if !db
        .professional_can_access_patient(&principal.user_id, &original.patient_id)
        .map_err(CommandError::from)?
    {
        return Err(AppError::Forbidden.into());
    }
    let amendment = db
        .insert_clinical_record(
            &original.patient_id,
            &principal.user_id,
            original.appointment_id.as_deref(),
            &body,
            Some(&record_id),
        )
        .map_err(CommandError::from)?;
    audit::record(
        &db,
        Some(&principal),
        "clinical_record.amended",
        "clinical_record",
        Some(&amendment.id),
        "success",
        json!({"originalId":record_id}),
    )
    .map_err(CommandError::from)?;
    Ok(amendment)
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_restricted_notes(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
) -> CommandResult<Vec<ClinicalRecord>> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::ReadClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.restricted_notes(&patient_id, &actor.user_id)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn add_restricted_note(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
    body: String,
    amendment_of: Option<String>,
) -> CommandResult<ClinicalRecord> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::WriteClinicalRecords)?;
    let body = validation::required_text(&body, "Anotação restrita", 10, 20000)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.add_restricted_note(&patient_id, &actor.user_id, &body, amendment_of.as_deref())?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_care_reports(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
    before: Option<String>,
) -> CommandResult<serde_json::Value> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::ReadClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.care_reports(&patient_id, &actor.user_id, before.as_deref())?)
}
#[tauri::command(rename_all = "camelCase")]
pub fn change_care_report(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
    input: crate::infrastructure::database::care_reports::ReportInput,
) -> CommandResult<()> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::WriteClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.change_report(&patient_id, &actor.user_id, input)?)
}
#[tauri::command(rename_all = "camelCase")]
pub fn print_care_report(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
    id: String,
) -> CommandResult<serde_json::Value> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::WriteClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.print_report(&patient_id, &actor.user_id, &id)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_follow_ups(
    state: State<'_, AppState>,
    session_token: String,
    query: crate::infrastructure::database::follow_ups::FollowQuery,
) -> CommandResult<serde_json::Value> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::ReadClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.follow_ups(&actor.user_id, query)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn follow_up_team(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
) -> CommandResult<Vec<serde_json::Value>> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::WriteClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.follow_up_team(&actor.user_id, &patient_id)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn change_follow_up(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
    input: crate::infrastructure::database::follow_ups::FollowInput,
) -> CommandResult<()> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::WriteClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.change_follow_up(&actor.user_id, &patient_id, input)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_groups(
    state: State<'_, AppState>,
    session_token: String,
    before: Option<String>,
) -> CommandResult<serde_json::Value> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::ReadClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.groups(&actor.user_id, before.as_deref())?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn record_group(
    state: State<'_, AppState>,
    session_token: String,
    input: crate::infrastructure::database::groups::GroupInput,
) -> CommandResult<()> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::WriteClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.record_group(&actor.user_id, input)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_group_amendments(
    state: State<'_, AppState>,
    session_token: String,
    session_id: String,
    before: Option<u32>,
) -> CommandResult<serde_json::Value> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::ReadClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.group_amendments(&actor.user_id, &session_id, before)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn amend_group(
    state: State<'_, AppState>,
    session_token: String,
    session_id: String,
    input: crate::infrastructure::database::groups::GroupAmendInput,
) -> CommandResult<serde_json::Value> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::WriteClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.amend_group(&actor.user_id, &session_id, input)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_consents(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
    before: Option<String>,
) -> CommandResult<serde_json::Value> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::ReadClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.consents(&actor.user_id, &patient_id, before.as_deref())?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn record_consent(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
    input: crate::infrastructure::database::consents::ConsentInput,
) -> CommandResult<()> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::WriteClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.record_consent(&actor.user_id, &patient_id, input)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_observations(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
    before: Option<String>,
) -> CommandResult<serde_json::Value> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::ReadClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.observations(&actor.user_id, &patient_id, before.as_deref())?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn record_observation(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
    input: crate::infrastructure::database::observations::ObservationInput,
) -> CommandResult<()> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::WriteClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.record_observation(&actor.user_id, &patient_id, input)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn care_summary(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
    kind: String,
    id: Option<String>,
) -> CommandResult<serde_json::Value> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::ReadClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.care_summary(&actor.user_id, &patient_id, &kind, id.as_deref())?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn review_summary(
    state: State<'_, AppState>,
    session_token: String,
    patient_id: String,
    input: crate::infrastructure::database::summary::SummaryInput,
) -> CommandResult<()> {
    let actor = authenticate(&state, &session_token)?;
    require(&actor, Permission::WriteClinicalRecords)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.review_summary(&actor.user_id, &patient_id, input)?)
}
