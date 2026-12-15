use super::Database;
use crate::error::AppError;
use rusqlite::params;
use serde_json::json;

const NURSE: &str = "Enfermagem (enfermeiro)";
const TECH: &str = "Enfermagem (técnico)";
const ASSISTANT: &str = "Enfermagem (auxiliar)";

impl Database {
    pub fn set_nursing_category(
        &self,
        actor: &str,
        user_id: &str,
        expected: &str,
        category: &str,
    ) -> Result<(), AppError> {
        if !matches!(category, NURSE | TECH | ASSISTANT) {
            return Err(AppError::Validation(
                "Categoria de enfermagem inválida.".into(),
            ));
        }
        let (old, registration) = expected.split_once(" · ").ok_or(AppError::Forbidden)?;
        if !matches!(old, "Enfermagem" | NURSE | TECH | ASSISTANT)
            || registration.trim().is_empty()
            || old == category
        {
            return Err(AppError::Validation(
                "Confira a categoria e o registro profissional.".into(),
            ));
        }
        let tx = self.connection.unchecked_transaction()?;
        let allowed: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM users WHERE id=?1
             AND role IN ('owner','admin') AND status='active')",
            [actor],
            |row| row.get(0),
        )?;
        if !allowed || actor == user_id {
            return Err(AppError::Forbidden);
        }
        let changed = tx.execute(
            "UPDATE users SET professional_registration=?1, updated_at=?2
             WHERE id=?3 AND role='psychologist' AND professional_registration=?4",
            params![
                format!("{category} · {registration}"),
                chrono::Utc::now().to_rfc3339(),
                user_id,
                expected
            ],
        )?;
        if changed != 1 {
            return Err(AppError::Conflict(
                "Perfil alterado. Atualize a lista de usuários.".into(),
            ));
        }
        self.insert_audit_event(
            Some(actor),
            "user.nursing_category",
            "user",
            Some(user_id),
            "success",
            &json!({"from":old,"to":category}),
        )?;
        tx.commit()?;
        Ok(())
    }

    // Local records are text. Restrict the headings emitted by the guided editor.
    pub(super) fn check_nursing_template(&self, author: &str, body: &str) -> Result<(), AppError> {
        let allowed: &[&str] = match body.trim_start().lines().next().unwrap_or_default().trim() {
            "Processo de enfermagem"
            | "Consulta de enfermagem"
            | "Evolução de enfermagem"
            | "Checagem de cuidados pelo enfermeiro" => &[NURSE],
            "Checagem de cuidados sob supervisão" | "Anotação de enfermagem sob supervisão" => {
                &[TECH, ASSISTANT]
            }
            "Anotação de enfermagem" => &["Enfermagem", NURSE],
            _ => return Ok(()),
        };
        let registration: Option<String> = self.connection.query_row(
            "SELECT professional_registration FROM users
             WHERE id=?1 AND role='psychologist' AND status='active'",
            [author],
            |row| row.get(0),
        )?;
        let area = registration
            .as_deref()
            .and_then(|value| value.split_once(" · "))
            .map(|pair| pair.0)
            .unwrap_or_default();
        if !allowed.contains(&area) {
            self.insert_audit_event(
                Some(author),
                "record.nursing_template",
                "record",
                None,
                "denied",
                &json!({}),
            )?;
            return Err(AppError::Forbidden);
        }
        Ok(())
    }
}
