pub mod audit;
pub mod auth;
pub mod backup;
pub mod clinic;
pub mod clinical;
pub mod documents;
pub mod finance;
pub mod patients;
pub mod reports;
pub mod scheduling;
pub mod settings;
pub mod sync;
pub mod update;
pub mod users;

use crate::{application::authorization::Principal, error::AppError, state::AppState};

pub(crate) fn authenticate(state: &AppState, token: &str) -> Result<Principal, AppError> {
    if crate::infrastructure::portable_backup::has_interrupted_restore(&state.data_dir)? {
        return Err(AppError::Conflict(
            "Reabra o aplicativo para recuperar a restauração interrompida.".into(),
        ));
    }
    state.sessions.principal(token)
}

pub(crate) fn scoped_database<'a>(
    state: &'a AppState,
    token: &str,
    module: &str,
    write: bool,
) -> Result<std::sync::MutexGuard<'a, crate::infrastructure::database::Database>, AppError> {
    let db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco indisponível".into()))?;
    // Role changes revoke sessions under this same lock. A command waiting
    // for the database must not inherit permissions granted after it started.
    let current = authenticate(state, token)?;
    db.check_local_access(&current.user_id, module, write)?;
    Ok(db)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        domain::models::Role, infrastructure::database::Database, security::session::SessionStore,
    };
    use std::sync::Mutex;
    use zeroize::Zeroizing;

    #[test]
    fn queued_command_cannot_use_a_session_revoked_after_initial_authentication() {
        let dir = tempfile::tempdir().unwrap();
        let key = vec![7; 32];
        let db = Database::open(&dir.path().join("test.db"), &key).unwrap();
        let user = db
            .insert_user("Recepção", "recepcao", "hash", &Role::Receptionist, None)
            .unwrap();
        let state = AppState {
            database: Mutex::new(db),
            sessions: SessionStore::default(),
            data_dir: dir.path().to_owned(),
            database_key: Zeroizing::new(key),
        };
        let principal = Principal {
            user_id: user.id.clone(),
            display_name: user.display_name.clone(),
            role: user.role.clone(),
        };
        let token = state.sessions.create(principal, user, 15).unwrap().token;
        assert!(scoped_database(&state, &token, "schedule", true).is_ok());
        let actor = authenticate(&state, &token).unwrap();
        state.sessions.revoke_user(&actor.user_id).unwrap();
        assert!(matches!(
            scoped_database(&state, &token, "schedule", true),
            Err(AppError::InvalidSession)
        ));
    }
}
