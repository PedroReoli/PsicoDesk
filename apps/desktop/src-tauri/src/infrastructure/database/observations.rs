use super::Database;
use crate::error::AppError;
use chrono::{NaiveDate, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
#[serde(
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    tag = "action",
    deny_unknown_fields
)]
pub enum ObservationInput {
    Measure {
        request_id: Uuid,
        indicator: String,
        unit: String,
        method: String,
        value: String,
        observed_on: NaiveDate,
        context: String,
    },
    Void {
        request_id: Uuid,
        voids: Uuid,
        reason: String,
    },
}

fn decimal(s: &str) -> bool {
    let unsigned = s.strip_prefix('-').unwrap_or(s);
    let (whole, part) = unsigned
        .split_once('.')
        .map_or((unsigned, None), |(a, b)| (a, Some(b)));
    let digits = |v: &str, max: usize| {
        !v.is_empty() && v.len() <= max && v.bytes().all(|b| b.is_ascii_digit())
    };
    digits(whole, 9)
        && (whole == "0" || !whole.starts_with('0'))
        && part.map_or(true, |v| digits(v, 6))
}
fn decode(s: &str) -> Result<Value, AppError> {
    serde_json::from_str::<Value>(s)
        .ok()
        .filter(|v| v.is_object())
        .ok_or_else(|| AppError::Internal("Medida inválida.".into()))
}
impl Database {
    pub(super) fn linked_author(
        &self,
        user: &str,
        patient: &str,
        resource: &str,
    ) -> Result<String, AppError> {
        let name:Option<String>=self.connection.query_row("SELECT display_name FROM users u JOIN patient_professionals p ON p.professional_id=u.id WHERE u.id=?1 AND u.status='active' AND u.role='psychologist' AND p.patient_id=?2 AND p.scope='clinical'",params![user,patient],|r|r.get(0)).optional()?;
        if let Some(name) = name {
            return Ok(name);
        }
        self.insert_audit_event(
            Some(user),
            &format!("{resource}.access"),
            resource,
            None,
            "denied",
            &json!({"patientId":(resource!="group").then(||uuid::Uuid::parse_str(patient).ok()).flatten()}),
        )?;
        Err(AppError::Forbidden)
    }
    pub fn observations(
        &self,
        user: &str,
        patient: &str,
        before: Option<&str>,
    ) -> Result<Value, AppError> {
        self.linked_author(user, patient, "observation")?;
        let mut stmt=self.connection.prepare("SELECT id,author_id,snapshot,created_at FROM observations WHERE patient_id=?1 AND (?2 IS NULL OR (created_at,id)<(SELECT created_at,id FROM observations WHERE patient_id=?1 AND id=?2)) ORDER BY created_at DESC,id DESC LIMIT 51")?;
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
            "observation.listed",
            "patient",
            Some(patient),
            "success",
            &json!({"count":items.len()}),
        )?;
        Ok(json!({"items":items,"next":next}))
    }
    pub fn record_observation(
        &self,
        user: &str,
        patient: &str,
        input: ObservationInput,
    ) -> Result<(), AppError> {
        let author = self.linked_author(user, patient, "observation")?;
        let invalid = || AppError::Validation("Confira a medida e a data.".into());
        let conflict =
            || AppError::Conflict("Confira o histórico antes de registrar novamente.".into());
        let len = |s: &str| s.trim().encode_utf16().count();
        let (id, voids, event) = match &input {
            ObservationInput::Measure {
                request_id,
                indicator,
                method,
                unit,
                value,
                observed_on,
                context,
            } => {
                if !(2..=120).contains(&len(indicator))
                    || !(2..=160).contains(&len(method))
                    || !(1..=40).contains(&len(unit))
                    || len(context) > 1000
                    || !decimal(value)
                    || observed_on.to_string().len() != 10
                    || observed_on.to_string().starts_with("0000")
                    || *observed_on > (Utc::now() + chrono::Duration::hours(14)).date_naive()
                {
                    return Err(invalid());
                }
                (request_id.to_string(), None, "observation.measure")
            }
            ObservationInput::Void {
                request_id,
                voids,
                reason,
            } => {
                if !(2..=1000).contains(&len(reason)) {
                    return Err(invalid());
                }
                (
                    request_id.to_string(),
                    Some(voids.to_string()),
                    "observation.void",
                )
            }
        };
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
                "SELECT snapshot FROM observations WHERE id=?1 AND patient_id=?2 AND author_id=?3",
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
                "observation.replayed",
                "observation",
                Some(&id),
                "success",
                &json!({}),
            )?;
            tx.commit()?;
            return Ok(());
        }
        if let Some(parent) = &voids {
            let valid:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM observations WHERE patient_id=?1 AND author_id=?2 AND id=?3 AND voids IS NULL)",params![patient,user,parent],|r|r.get(0))?;
            if !valid {
                self.insert_audit_event(
                    Some(user),
                    event,
                    "observation",
                    None,
                    "denied",
                    &json!({}),
                )?;
                tx.commit()?;
                return Err(AppError::NotFound);
            }
        }
        body["requestHash"] = json!(hash);
        body["author"] = json!(author);
        let count=tx.execute("INSERT INTO observations(id,patient_id,author_id,voids,snapshot,created_at) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT DO NOTHING",params![id,patient,user,voids,body.to_string(),Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Nanos,true)])?;
        if count != 1 {
            return Err(conflict());
        }
        self.insert_audit_event(
            Some(user),
            event,
            "observation",
            Some(&id),
            "success",
            &json!({}),
        )?;
        tx.commit()?;
        Ok(())
    }
}
