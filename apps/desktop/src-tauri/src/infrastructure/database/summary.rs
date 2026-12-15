use super::Database;
use crate::error::AppError;
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SummaryInput {
    request_id: Uuid,
    previous_id: Option<Uuid>,
    kind: String,
    status: String,
    source: String,
    review: String,
    items: Vec<Value>,
}
fn invalid() -> AppError {
    AppError::Validation("Confira os dados do resumo.".into())
}
fn conflict() -> AppError {
    AppError::Conflict("O resumo mudou. Recarregue e confira a revisão mais recente.".into())
}
fn decode(s: &str) -> Result<Value, AppError> {
    serde_json::from_str::<Value>(s)
        .ok()
        .filter(|v| v.is_object())
        .ok_or_else(|| AppError::Internal("Resumo inválido.".into()))
}
fn valid_text(s: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&s.trim().encode_utf16().count())
}
impl SummaryInput {
    fn validate(&mut self) -> Result<(), AppError> {
        if !matches!(self.kind.as_str(), "allergies" | "medications")
            || !matches!(self.status.as_str(), "unknown" | "none" | "reported")
            || (self.status == "reported") == self.items.is_empty()
            || self.items.len() > 60
            || !valid_text(&self.source, 2, 240)
            || !valid_text(&self.review, 2, 1500)
        {
            return Err(invalid());
        }
        self.source = self.source.trim().into();
        self.review = self.review.trim().into();
        for row in &mut self.items {
            let map = row.as_object_mut().ok_or_else(invalid)?;
            for v in map.values_mut() {
                *v = json!(v.as_str().ok_or_else(invalid)?.trim());
            }
            let field = |name: &str| map.get(name).and_then(Value::as_str).unwrap_or("");
            let valid = if self.kind == "allergies" {
                map.len() == 5
                    && ["substance", "reaction", "when"]
                        .iter()
                        .all(|key| valid_text(field(key), 1, 240))
                    && matches!(
                        field("severity"),
                        "unknown" | "mild" | "moderate" | "severe"
                    )
                    && matches!(field("certainty"), "suspected" | "confirmed")
            } else {
                map.len() == 3
                    && valid_text(field("name"), 1, 240)
                    && valid_text(field("regimen"), 1, 500)
                    && matches!(field("use"), "current" | "uncertain")
            };
            if !valid {
                return Err(invalid());
            }
        }
        Ok(())
    }
}

impl Database {
    pub fn care_summary(
        &self,
        user: &str,
        patient: &str,
        kind: &str,
        id: Option<&str>,
    ) -> Result<Value, AppError> {
        self.linked_author(user, patient, "summary")?;
        if !matches!(kind, "allergies" | "medications") {
            return Err(invalid());
        }
        let row=self.connection.query_row("SELECT id,version,previous_id,created_at,snapshot FROM care_summary WHERE patient_id=?1 AND kind=?2 AND (?3 IS NULL OR id=?3) ORDER BY version DESC LIMIT 1",params![patient,kind,id],|r|Ok((r.get::<_,String>(0)?,r.get::<_,i64>(1)?,r.get::<_,Option<String>>(2)?,r.get::<_,String>(3)?,r.get::<_,String>(4)?))).optional()?;
        let entry = if let Some((key, version, previous, created, data)) = row {
            let mut body = decode(&data)?;
            if let Some(map) = body.as_object_mut() {
                map.remove("requestHash");
            }
            body["id"] = json!(key);
            body["version"] = json!(version);
            body["previousId"] = json!(previous);
            body["createdAt"] = json!(created);
            body
        } else if id.is_some() {
            return Err(AppError::NotFound);
        } else {
            Value::Null
        };
        self.insert_audit_event(
            Some(user),
            "summary.viewed",
            "patient",
            Some(patient),
            "success",
            &json!({}),
        )?;
        Ok(json!({"entry":entry}))
    }
    pub fn review_summary(
        &self,
        user: &str,
        patient: &str,
        mut input: SummaryInput,
    ) -> Result<(), AppError> {
        let author = self.linked_author(user, patient, "summary")?;
        input.validate()?;
        let id = input.request_id.to_string();
        let previous = input.previous_id.map(|v| v.to_string());
        let hash = hex::encode(Sha256::digest(
            serde_json::to_vec(&input).map_err(|_| invalid())?,
        ));
        let tx = self.connection.unchecked_transaction()?;
        let existing: Option<String> = tx
            .query_row(
                "SELECT snapshot FROM care_summary WHERE patient_id=?1 AND author_id=?2 AND id=?3",
                params![patient, user, id],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(raw) = existing {
            if decode(&raw)?["requestHash"] != hash {
                return Err(conflict());
            }
            self.insert_audit_event(
                Some(user),
                "summary.replayed",
                "summary",
                Some(&id),
                "success",
                &json!({}),
            )?;
            tx.commit()?;
            return Ok(());
        }
        let latest:Option<(String,i64)>=tx.query_row("SELECT id,version FROM care_summary WHERE patient_id=?1 AND kind=?2 ORDER BY version DESC LIMIT 1",params![patient,input.kind],|r|Ok((r.get(0)?,r.get(1)?))).optional()?;
        if latest.as_ref().map(|r| &r.0) != previous.as_ref() {
            return Err(conflict());
        }
        let version = latest.map_or(1, |r| r.1 + 1);
        let data = json!({"kind":input.kind,"items":input.items,"source":input.source,"review":input.review,"status":input.status,"author":author,"requestHash":hash});
        let count=tx.execute("INSERT INTO care_summary(id,patient_id,author_id,kind,previous_id,version,created_at,snapshot) VALUES(?1,?2,?3,?4,?5,?6,?7,?8) ON CONFLICT DO NOTHING",params![id,patient,user,input.kind,previous,version,Utc::now().to_rfc3339(),data.to_string()])?;
        if count != 1 {
            return Err(conflict());
        }
        self.insert_audit_event(
            Some(user),
            "summary.reviewed",
            "summary",
            Some(&id),
            "success",
            &json!({}),
        )?;
        tx.commit()?;
        Ok(())
    }
}
