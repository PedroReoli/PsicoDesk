use rusqlite::params;

use super::Database;
use crate::{
    domain::models::{LocalAuditEvent, LocalAuditPage},
    error::AppError,
};

impl Database {
    pub fn list_local_audit_events(
        &self,
        before: Option<&str>,
        result: Option<&str>,
        patient: Option<&str>,
    ) -> Result<LocalAuditPage, AppError> {
        const PAGE_SIZE: usize = 25;
        let before = before
            .map(|value| {
                value
                    .parse::<i64>()
                    .ok()
                    .filter(|value| *value > 0)
                    .ok_or_else(|| AppError::Validation("Cursor de auditoria inválido.".into()))
            })
            .transpose()?;
        if result.is_some_and(|value| !matches!(value, "success" | "failure" | "denied")) {
            return Err(AppError::Validation(
                "Resultado de auditoria inválido.".into(),
            ));
        }

        let patient = patient
            .map(|s| {
                uuid::Uuid::parse_str(s)
                    .map(|v| v.to_string())
                    .map_err(|_| AppError::Validation("Identificador de paciente inválido.".into()))
            })
            .transpose()?;
        let mut statement = self.connection.prepare(
            "SELECT a.rowid, a.id, a.action, a.result, a.created_at, u.display_name || ' · @' || u.username
               FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id
              WHERE (?1 IS NULL OR a.rowid < ?1) AND (?2 IS NULL OR a.result = ?2)
              AND (?4 IS NULL OR (a.entity_type='patient' AND a.entity_id=?4)
                OR json_extract(a.metadata_json,'$.patientId')=?4
                OR EXISTS(SELECT 1 FROM json_each(a.metadata_json,'$.patientIds') WHERE value=?4)
                OR (a.entity_type,a.entity_id) IN (
                  SELECT 'clinical_record',id FROM clinical_records WHERE patient_id=?4
                  UNION ALL SELECT 'restricted',id FROM restricted_notes WHERE patient_id=?4
                  UNION ALL SELECT 'report',id FROM care_reports WHERE patient_id=?4
                  UNION ALL SELECT 'summary',id FROM care_summary WHERE patient_id=?4
                  UNION ALL SELECT 'observation',id FROM observations WHERE patient_id=?4
                  UNION ALL SELECT 'followup',id FROM follow_ups WHERE patient_id=?4
                  UNION ALL SELECT 'consent',id FROM consents WHERE patient_id=?4
                  UNION ALL SELECT 'appointment',id FROM appointments WHERE patient_id=?4
                  UNION ALL SELECT 'document',id FROM documents WHERE patient_id=?4
                  UNION ALL SELECT 'charge',id FROM charges WHERE patient_id=?4
                  UNION ALL SELECT 'payment',p.id FROM payments p JOIN charges c ON c.id=p.charge_id WHERE c.patient_id=?4))
              ORDER BY a.rowid DESC LIMIT ?3",
        )?;
        let mut events = statement
            .query_map(
                params![before, result, (PAGE_SIZE + 1) as i64, patient],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        LocalAuditEvent {
                            id: row.get(1)?,
                            action: row.get(2)?,
                            result: row.get(3)?,
                            created_at: row.get(4)?,
                            actor_name: row.get(5)?,
                        },
                    ))
                },
            )?
            .collect::<Result<Vec<_>, _>>()?;

        let has_more = events.len() > PAGE_SIZE;
        events.truncate(PAGE_SIZE);
        let next_cursor = if has_more {
            events.last().map(|(index, _)| index.to_string())
        } else {
            None
        };
        Ok(LocalAuditPage {
            items: events.into_iter().map(|(_, event)| event).collect(),
            next_cursor,
        })
    }
}
