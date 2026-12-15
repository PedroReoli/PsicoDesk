use tauri::State;

use crate::{
    application::authorization::{require, Permission},
    commands::authenticate,
    domain::models::DashboardReport,
    error::{CommandError, CommandResult},
    state::AppState,
};

#[tauri::command(rename_all = "camelCase")]
pub fn get_dashboard_report(
    state: State<'_, AppState>,
    session_token: String,
) -> CommandResult<DashboardReport> {
    let principal = authenticate(&state, &session_token).map_err(CommandError::from)?;
    require(&principal, Permission::ViewDashboard).map_err(CommandError::from)?;

    crate::commands::scoped_database(&state, &principal.user_id, "dashboard", false)?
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
    let db = crate::commands::scoped_database(&state, &principal.user_id, "schedule", false)?;
    Ok(db.attendance_report(&principal, &from, &to)?)
}
