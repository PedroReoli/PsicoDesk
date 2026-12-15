use tauri::State;

use crate::{
    application::authorization::{require, Permission},
    commands::authenticate,
    domain::models::DashboardReport,
    error::{AppError, CommandError, CommandResult},
    state::AppState,
};

#[tauri::command(rename_all = "camelCase")]
pub fn get_dashboard_report(
    state: State<'_, AppState>,
    session_token: String,
) -> CommandResult<DashboardReport> {
    let principal = authenticate(&state, &session_token).map_err(CommandError::from)?;
    require(&principal, Permission::ViewDashboard).map_err(CommandError::from)?;

    state
        .database
        .lock()
        .map_err(|_| CommandError::from(AppError::Internal("database lock poisoned".into())))?
        .dashboard_report(&principal)
        .map_err(Into::into)
}

#[tauri::command(rename_all = "camelCase")]
pub fn attendance_report(
    state: State<'_, AppState>,
    session_token: String,
    from: String,
    to: String,
) -> CommandResult<serde_json::Value> {
    let principal = authenticate(&state, &session_token)?;
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    Ok(db.attendance_report(&principal, &from, &to)?)
}
