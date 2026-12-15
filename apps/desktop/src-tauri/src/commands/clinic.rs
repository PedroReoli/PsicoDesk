use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::State;

use crate::{
    application::audit,
    commands::authenticate,
    domain::models::Role,
    error::{AppError, CommandError, CommandResult},
    infrastructure::clinic_transfer,
    state::AppState,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicImportInput {
    server: String,
    code: String,
}

#[tauri::command(rename_all = "camelCase")]
pub async fn send_clinic_import(
    state: State<'_, AppState>,
    session_token: String,
    input: ClinicImportInput,
) -> CommandResult<Value> {
    if authenticate(&state, &session_token)?.role != Role::Owner {
        return Err(AppError::Forbidden.into());
    }
    let mut endpoint = reqwest::Url::parse(input.server.trim())
        .map_err(|_| AppError::Validation("Informe o endereço HTTPS da clínica.".into()))?;
    if endpoint.scheme() != "https"
        || endpoint.host_str().is_none()
        || !endpoint.username().is_empty()
        || endpoint.password().is_some()
        || endpoint.query().is_some()
        || endpoint.fragment().is_some()
        || !matches!(endpoint.path(), "/" | "/clinic" | "/clinic/")
    {
        return Err(AppError::Validation("Informe o endereço HTTPS da clínica.".into()).into());
    }
    endpoint.set_path("/clinic/api/import");
    let code = input.code.trim();
    if code.len() != 48
        || !code
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
    {
        return Err(AppError::Validation("Código de migração inválido.".into()).into());
    }

    let (payload, expected) = build_transfer(&state, &session_token)?;
    let response = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|_| AppError::Internal("Não foi possível preparar a conexão.".into()))?
        .post(endpoint)
        .header("X-Healthly-Clinic", "1")
        .header("Content-Type", "application/json")
        .bearer_auth(code)
        .body(payload)
        .send()
        .await
        .map_err(|_| {
            AppError::Conflict(
                "Falha de conexão. Confira o destino e tente o mesmo código dentro da validade."
                    .into(),
            )
        })?;
    let status = response.status();
    let data: Value = response.json().await.map_err(|_| {
        AppError::Conflict("O servidor não respondeu como uma clínica Healthly.".into())
    })?;
    if !status.is_success() {
        let message = data["message"]
            .as_str()
            .unwrap_or("A importação foi recusada pela clínica.");
        return Err(AppError::Conflict(message.to_owned()).into());
    }
    if data != expected {
        return Err(AppError::Conflict(
            "Os totais devolvidos não conferem com a cópia. Confira o portal antes de continuar."
                .into(),
        )
        .into());
    }
    Ok(data)
}

fn build_transfer(state: &AppState, session_token: &str) -> Result<(Vec<u8>, Value), CommandError> {
    let principal = authenticate(state, session_token)?;
    if principal.role != Role::Owner {
        return Err(AppError::Forbidden.into());
    }
    let mut db = state
        .database
        .lock()
        .map_err(|_| AppError::Internal("Banco local indisponível.".into()))?;
    let transaction = db.connection.transaction().map_err(AppError::from)?;
    let data = clinic_transfer::prepare(
        &transaction,
        &state.data_dir.join("documents"),
        state.database_key.as_slice(),
    )?;
    transaction.commit().map_err(AppError::from)?;
    audit::record(
        &db,
        Some(&principal),
        "clinic.import.prepared",
        "clinic",
        None,
        "success",
        json!({}),
    )?;
    Ok(data)
}
