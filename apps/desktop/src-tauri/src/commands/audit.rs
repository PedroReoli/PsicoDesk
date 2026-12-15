use serde_json::json;
use tauri::State;

use crate::{
    application::{
        audit,
        authorization::{require, Permission},
    },
    commands::authenticate,
    domain::models::LocalAuditPage,
    error::{AppError, CommandError, CommandResult},
    state::AppState,
};

#[tauri::command(rename_all = "camelCase")]
pub fn list_local_audit_events(
    state: State<'_, AppState>,
    session_token: String,
    before: Option<String>,
    result: Option<String>,
    patient_id: Option<String>,
) -> CommandResult<LocalAuditPage> {
    let principal = authenticate(&state, &session_token).map_err(CommandError::from)?;
    require(&principal, Permission::ReadAudit).map_err(CommandError::from)?;
    let db = state
        .database
        .lock()
        .map_err(|_| CommandError::from(AppError::Internal("database lock poisoned".into())))?;
    let page = db
        .list_local_audit_events(before.as_deref(), result.as_deref(), patient_id.as_deref())
        .map_err(CommandError::from)?;
    audit::record(
        &db,
        Some(&principal),
        "audit.read",
        "audit",
        None,
        "success",
        json!({"patientId":patient_id.map(|p|p.to_lowercase())}),
    )
    .map_err(CommandError::from)?;
    Ok(page)
}
