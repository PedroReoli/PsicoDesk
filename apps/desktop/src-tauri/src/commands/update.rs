use crate::{
    commands::authenticate,
    domain::models::Role,
    error::{AppError, CommandResult},
    state::AppState,
};
use tauri::State;

#[tauri::command(rename_all = "camelCase")]
pub async fn desktop_update(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    session_token: String,
    expected_version: Option<String>,
) -> CommandResult<Option<String>> {
    if !matches!(authenticate(&state, &session_token)?.role, Role::Owner) {
        return Err(AppError::Forbidden.into());
    }
    #[cfg(all(windows, feature = "tauri-plugin-updater"))]
    {
        use tauri_plugin_updater::UpdaterExt;
        let fail =
            |_| AppError::Conflict("Não foi possível verificar o canal de atualização.".into());
        let updater = app
            .updater_builder()
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .map_err(fail)?;
        let Some(update) = updater.check().await.map_err(fail)? else {
            return Ok(None);
        };
        if update.download_url.scheme() != "https"
            || !update.download_url.username().is_empty()
            || update.download_url.password().is_some()
        {
            return Err(AppError::Security("Origem de atualização inválida.".into()).into());
        }
        let Some(version) = expected_version else {
            return Ok(Some(update.version.clone()));
        };
        if version != update.version {
            return Err(AppError::Conflict(
                "A versão disponível mudou. Consulte novamente.".into(),
            )
            .into());
        }
        let bytes = update.download(|_, _| {}, || {}).await.map_err(|_| {
            AppError::Security("Falha no download ou na validação da assinatura.".into())
        })?;
        if !matches!(authenticate(&state, &session_token)?.role, Role::Owner) {
            return Err(AppError::Forbidden.into());
        }
        update
            .install(bytes)
            .map_err(|_| AppError::Conflict("O instalador não pôde ser iniciado.".into()))?;
        Ok(Some(version))
    }
    #[cfg(not(all(windows, feature = "tauri-plugin-updater")))]
    {
        let _ = (app, expected_version);
        Err(
            AppError::Conflict("Esta edição não tem canal de atualização configurado.".into())
                .into(),
        )
    }
}
