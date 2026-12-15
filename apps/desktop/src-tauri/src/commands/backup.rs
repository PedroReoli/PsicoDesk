use serde::Deserialize;
use serde_json::json;
use tauri::{Manager, State};

use crate::{
    application::{
        audit,
        authorization::{require, Permission},
    },
    commands::authenticate,
    domain::models::{BackupInfo, RestoreBackupInput},
    error::{AppError, CommandError, CommandResult},
    infrastructure::{backup, portable_backup},
    state::AppState,
    sync::SyncRuntime,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableBackupInput {
    passphrase: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestorePortableBackupInput {
    backup_id: String,
    passphrase: String,
    confirmation: String,
}

#[tauri::command(rename_all = "camelCase")]
pub fn create_backup(
    state: State<'_, AppState>,
    session_token: String,
) -> CommandResult<BackupInfo> {
    let principal = authenticate(&state, &session_token).map_err(CommandError::from)?;
    require(&principal, Permission::ManageBackups).map_err(CommandError::from)?;
    let db = state
        .database
        .lock()
        .map_err(|_| CommandError::from(AppError::Internal("database lock poisoned".into())))?;
    let info = backup::create(
        &db,
        state.database_key.as_slice(),
        &state.data_dir.join("backups"),
    )
    .map_err(CommandError::from)?;
    audit::record(
        &db,
        Some(&principal),
        "backup.created",
        "backup",
        Some(&info.id),
        "success",
        json!({"sizeBytes":info.size_bytes}),
    )
    .map_err(CommandError::from)?;
    Ok(info)
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_backups(
    state: State<'_, AppState>,
    session_token: String,
) -> CommandResult<Vec<BackupInfo>> {
    let principal = authenticate(&state, &session_token).map_err(CommandError::from)?;
    require(&principal, Permission::ManageBackups).map_err(CommandError::from)?;
    backup::list(&state.data_dir.join("backups")).map_err(Into::into)
}

#[tauri::command(rename_all = "camelCase")]
pub fn restore_backup(
    state: State<'_, AppState>,
    runtime: State<'_, SyncRuntime>,
    session_token: String,
    input: RestoreBackupInput,
) -> CommandResult<()> {
    let principal = authenticate(&state, &session_token).map_err(CommandError::from)?;
    require(&principal, Permission::ManageBackups).map_err(CommandError::from)?;
    if input.confirmation != "RESTAURAR BACKUP" {
        return Err(AppError::Validation("Digite RESTAURAR BACKUP para confirmar.".into()).into());
    }
    let _sync = runtime.pause_for_local_change().map_err(AppError::from)?;
    let mut db = state
        .database
        .lock()
        .map_err(|_| CommandError::from(AppError::Internal("database lock poisoned".into())))?;
    let safety = backup::create(
        &db,
        state.database_key.as_slice(),
        &state.data_dir.join("backups"),
    )
    .map_err(CommandError::from)?;
    audit::record(
        &db,
        Some(&principal),
        "backup.restore_requested",
        "backup",
        Some(&input.backup_id),
        "success",
        json!({"safetyBackupId":safety.id}),
    )
    .map_err(CommandError::from)?;
    backup::restore(
        &mut db,
        state.database_key.as_slice(),
        &state.data_dir.join("backups"),
        &input.backup_id,
    )
    .map_err(CommandError::from)?;
    crate::sync::initialize_connection(&db.connection).map_err(AppError::from)?;
    state.sessions.clear().map_err(CommandError::from)?;
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub fn export_portable_backup(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    session_token: String,
    input: PortableBackupInput,
) -> CommandResult<portable_backup::PortableBackupInfo> {
    let principal = authenticate(&state, &session_token).map_err(CommandError::from)?;
    require(&principal, Permission::ManageBackups).map_err(CommandError::from)?;
    let directory = portable_directory(&app).map_err(CommandError::from)?;
    let db = state
        .database
        .lock()
        .map_err(|_| CommandError::from(AppError::Internal("database lock poisoned".into())))?;
    let info = portable_backup::export(
        &db,
        state.database_key.as_slice(),
        &state.data_dir.join("documents"),
        &directory,
        &input.passphrase,
    )
    .map_err(CommandError::from)?;
    audit::record(
        &db,
        Some(&principal),
        "backup.portable_exported",
        "backup",
        Some(&info.id),
        "success",
        json!({"sizeBytes":info.size_bytes}),
    )
    .map_err(CommandError::from)?;
    Ok(info)
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_portable_backups(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    session_token: String,
) -> CommandResult<Vec<portable_backup::PortableBackupInfo>> {
    let principal = authenticate(&state, &session_token).map_err(CommandError::from)?;
    require(&principal, Permission::ManageBackups).map_err(CommandError::from)?;
    let directory = portable_directory(&app).map_err(CommandError::from)?;
    let mut entries = portable_backup::list(&directory)?;
    entries.extend(portable_backup::list(&legacy_portable_directory(&app)?)?);
    entries.sort_by(|a, b| b.id.cmp(&a.id));
    entries.dedup_by(|a, b| a.id == b.id);
    Ok(entries)
}

#[tauri::command(rename_all = "camelCase")]
pub fn restore_portable_backup(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, SyncRuntime>,
    session_token: String,
    input: RestorePortableBackupInput,
) -> CommandResult<()> {
    let principal = authenticate(&state, &session_token).map_err(CommandError::from)?;
    require(&principal, Permission::ManageBackups).map_err(CommandError::from)?;
    if input.confirmation != "RESTAURAR BACKUP PORTÁTIL" {
        return Err(AppError::Validation(
            "Digite RESTAURAR BACKUP PORTÁTIL para confirmar.".into(),
        )
        .into());
    }
    let mut directory = portable_directory(&app)?;
    if !portable_backup::list(&directory)?
        .iter()
        .any(|item| item.id == input.backup_id)
    {
        let previous = legacy_portable_directory(&app)?;
        if portable_backup::list(&previous)?
            .iter()
            .any(|item| item.id == input.backup_id)
        {
            directory = previous;
        }
    }
    let _sync = runtime.pause_for_local_change().map_err(AppError::from)?;
    let mut db = state
        .database
        .lock()
        .map_err(|_| CommandError::from(AppError::Internal("database lock poisoned".into())))?;
    let result = portable_backup::restore(
        &mut db,
        state.database_key.as_slice(),
        &state.data_dir.join("documents"),
        &directory,
        &input.backup_id,
        &input.passphrase,
        |restored, safety| {
            crate::sync::initialize_connection(&restored.connection).map_err(AppError::from)?;
            audit::record(
                restored,
                None,
                "backup.portable_restore",
                "backup",
                Some(&input.backup_id),
                "success",
                json!({"safetyBackupId":safety.id,"operatorId":principal.user_id}),
            )
        },
    );
    if let Err(error) = result {
        if !portable_backup::has_interrupted_restore(&state.data_dir)? {
            audit::record(
                &db,
                Some(&principal),
                "backup.portable_restore",
                "backup",
                Some(&input.backup_id),
                "failure",
                json!({}),
            )
            .map_err(CommandError::from)?;
        }
        return Err(CommandError::from(error));
    }
    state.sessions.clear().map_err(CommandError::from)?;
    Ok(())
}

// Only read previous exports here. New backups use the Healthly directory.
fn legacy_portable_directory(app: &tauri::AppHandle) -> Result<std::path::PathBuf, AppError> {
    app.path()
        .document_dir()
        .map(|dir| dir.join("PsicoDesk").join("Backups"))
        .map_err(|_| {
            AppError::Validation("A pasta Documentos não está disponível neste computador.".into())
        })
}

fn portable_directory(app: &tauri::AppHandle) -> Result<std::path::PathBuf, AppError> {
    let documents = app.path().document_dir().map_err(|_| {
        AppError::Validation("A pasta Documentos não está disponível neste computador.".into())
    })?;
    Ok(documents.join("Healthly").join("Backups"))
}
