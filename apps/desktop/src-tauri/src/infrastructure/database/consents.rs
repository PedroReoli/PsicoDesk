use super::Database;
use crate::error::AppError;
use chrono::{NaiveDate, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Representative {
    name: String,
    authority: String,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConsentInput {
    request_id: Uuid,
    action: String,
    decided_on: NaiveDate,
    evidence: String,
    representative: Option<Representative>,
    purpose: Option<String>,
    scope: Option<String>,
    recipient: Option<String>,
    expires_on: Option<NaiveDate>,
    revokes: Option<Uuid>,
}
fn decode(s: &str) -> Result<Value, AppError> {
    serde_json::from_str::<Value>(s)
        .ok()
        .filter(|v| v.is_object())
        .ok_or_else(|| AppError::Internal("Decisão inválida.".into()))
}
impl Database {
    pub fn consents(
        &self,
        user: &str,
        patient: &str,
        before: Option<&str>,
    ) -> Result<Value, AppError> {
        self.linked_author(user, patient, "consent")?;
        let mut stmt=self.connection.prepare("SELECT id,author_id,snapshot,created_at FROM consents WHERE patient_id=?1 AND (?2 IS NULL OR (created_at,id)<(SELECT created_at,id FROM consents WHERE patient_id=?1 AND id=?2)) ORDER BY created_at DESC,id DESC LIMIT 51")?;
        let rows = stmt.query_map(params![patient, before], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?;
        let mut items = Vec::new();
        for row in rows {
            let (id, author, data, created) = row?;
            let mut body = decode(&data)?;
            if let Some(map) = body.as_object_mut() {
                map.remove("requestHash");
            }
            body["id"] = json!(id);
            body["own"] = json!(author == user);
            body["createdAt"] = json!(created);
            items.push(body);
        }
        let next = if items.len() > 50 {
            items.pop();
            items[49]["id"].clone()
        } else {
            Value::Null
        };
        self.insert_audit_event(
            Some(user),
            "consent.listed",
            "patient",
            Some(patient),
            "success",
            &json!({"count":items.len()}),
        )?;
        Ok(json!({"items":items,"next":next}))
    }
    pub fn record_consent(
        &self,
        user: &str,
        patient: &str,
        input: ConsentInput,
    ) -> Result<(), AppError> {
        let author = self.linked_author(user, patient, "consent")?;
        let invalid = || AppError::Validation("Confira a decisão e a data.".into());
        let conflict =
            || AppError::Conflict("Confira o histórico antes de registrar novamente.".into());
        let len = |s: &str| s.trim().encode_utf16().count();

        let valid_date =
            |d: NaiveDate| d.to_string().len() == 10 && !d.to_string().starts_with("0000");
        if !valid_date(input.decided_on)
            || input.decided_on > (Utc::now() + chrono::Duration::hours(14)).date_naive()
            || !(2..=500).contains(&len(&input.evidence))
            || input.representative.as_ref().is_some_and(|r| {
                !(2..=160).contains(&len(&r.name)) || !(2..=200).contains(&len(&r.authority))
            })
        {
            return Err(invalid());
        }
        let event = match input.action.as_str() {
            "grant" | "decline" => {
                let recipient = input.recipient.as_deref().ok_or_else(invalid)?;
                if input.revokes.is_some()
                    || !matches!(
                        input.purpose.as_deref(),
                        Some(
                            "care"
                                | "telehealth"
                                | "sharing"
                                | "diagnosis"
                                | "recording"
                                | "research"
                                | "other"
                        )
                    )
                    || !(2..=1000).contains(&len(input.scope.as_deref().unwrap_or("")))
                    || len(recipient) > 200
                    || (input.purpose.as_deref() == Some("diagnosis")
                        && (!(2..=180).contains(&len(recipient))
                            || recipient.contains(['\n', '\r'])
                            || input
                                .scope
                                .as_deref()
                                .map_or(true, |s| len(s) > 500 || s.contains(['\n', '\r']))))
                    || (input.purpose.as_deref() == Some("sharing") && len(recipient) < 2)
                    || input.expires_on.is_some_and(|d| {
                        !valid_date(d) || input.action != "grant" || d < input.decided_on
                    })
                {
                    return Err(invalid());
                }
                if input.action == "grant" {
                    "consent.grant"
                } else {
                    "consent.decline"
                }
            }
            "revoke"
                if input.revokes.is_some()
                    && input.purpose.is_none()
                    && input.scope.is_none()
                    && input.recipient.is_none()
                    && input.expires_on.is_none() =>
            {
                "consent.revoke"
            }
            _ => return Err(invalid()),
        };
        let id = input.request_id.to_string();
        let revokes = input.revokes.map(|v| v.to_string());
        let mut body = serde_json::to_value(input).map_err(|_| invalid())?;
        if let Some(map) = body.as_object_mut() {
            map.remove("requestId");
            for v in map.values_mut() {
                if let Some(s) = v.as_str() {
                    *v = json!(s.trim());
                }
            }
        }
        let hash = hex::encode(Sha256::digest(body.to_string()));
        let tx = self.connection.unchecked_transaction()?;
        let existing: Option<String> = tx
            .query_row(
                "SELECT snapshot FROM consents WHERE id=?1 AND patient_id=?2 AND author_id=?3",
                params![id, patient, user],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(raw) = existing {
            if decode(&raw)?["requestHash"] != hash {
                return Err(conflict());
            }
            self.insert_audit_event(
                Some(user),
                "consent.replayed",
                "consent",
                Some(&id),
                "success",
                &json!({}),
            )?;
            tx.commit()?;
            return Ok(());
        }
        if let Some(parent) = &revokes {
            let target:Option<String>=tx.query_row("SELECT snapshot FROM consents WHERE patient_id=?1 AND id=?2 AND revokes IS NULL",params![patient,parent],|r|r.get(0)).optional()?;
            if let Some(raw) = target {
                let prior = decode(&raw)?;
                if prior["action"] != "grant"
                    || prior["decidedOn"].as_str() > body["decidedOn"].as_str()
                {
                    return Err(conflict());
                }
            } else {
                self.insert_audit_event(Some(user), event, "consent", None, "denied", &json!({}))?;
                tx.commit()?;
                return Err(AppError::NotFound);
            }
        }
        body["requestHash"] = json!(hash);
        body["author"] = json!(author);
        let count=tx.execute("INSERT INTO consents(id,patient_id,author_id,revokes,snapshot,created_at) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT DO NOTHING",params![id,patient,user,revokes,body.to_string(),Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Nanos,true)])?;
        if count != 1 {
            return Err(conflict());
        }
        self.insert_audit_event(
            Some(user),
            event,
            "consent",
            Some(&id),
            "success",
            &json!({}),
        )?;
        tx.commit()?;
        Ok(())
    }
}
