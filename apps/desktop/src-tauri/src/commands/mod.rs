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
