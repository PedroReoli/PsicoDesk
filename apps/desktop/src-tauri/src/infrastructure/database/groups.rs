use super::Database;
use crate::error::AppError;
use chrono::{NaiveDate, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use uuid::Uuid;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Participant {
    patient_id: Uuid,
    note: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GroupInput {
    request_id: Uuid,
    series: String,
    held_on: NaiveDate,
    duration: u16,
    objective: String,
    intervention: String,
    plan: String,
    participants: Vec<Participant>,
}

fn decode(s: &str) -> Result<Value, AppError> {
    serde_json::from_str(s).map_err(|_| AppError::Internal("Sessão inválida.".into()))
}

impl Database {
    pub fn record_group(&self, user: &str, input: GroupInput) -> Result<(), AppError> {
        let invalid =
            || AppError::Validation("Confira a sessão e as evoluções individuais.".into());
        let conflict = || AppError::Conflict("Identificador já utilizado.".into());
        let len = |v: &str| v.trim().encode_utf16().count();
        let mut ids = HashSet::new();
        let day = input.held_on.to_string();
        if !(2..=30).contains(&input.participants.len())
            || !(1..=720).contains(&input.duration)
            || !(2..=100).contains(&len(&input.series))
            || input.series.trim().contains(['\r', '\n'])
            || !(2..=1000).contains(&len(&input.objective))
            || !(2..=4000).contains(&len(&input.intervention))
            || !(2..=2000).contains(&len(&input.plan))
            || day.len() != 10
            || day.starts_with("0000")
            || input.held_on > (Utc::now() + chrono::Duration::hours(14)).date_naive()
            || input
                .participants
                .iter()
                .any(|p| !ids.insert(p.patient_id) || !(10..=5000).contains(&len(&p.note)))
        {
            return Err(invalid());
        }
        let tx = self.connection.unchecked_transaction()?;
        let mut author = String::new();
        for patient in ids {
            match self.linked_author(user, &patient.to_string(), "group") {
                Ok(name) => author = name,
                Err(err) => {
                    tx.commit()?;
                    return Err(err);
                }
            }
        }
        let id = input.request_id.to_string();
        let hash = hex::encode(Sha256::digest(
            serde_json::to_vec(&input).map_err(|_| invalid())?,
        ));
        let previous: Option<String> = tx
            .query_row(
                "SELECT snapshot FROM group_sessions WHERE id=?1 AND author_id=?2",
                params![id, user],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(raw) = previous {
            if decode(&raw)?["requestHash"] != hash {
                return Err(conflict());
            }
            self.insert_audit_event(
                Some(user),
                "group.replayed",
                "group",
                Some(&id),
                "success",
                &json!({}),
            )?;
            tx.commit()?;
            return Ok(());
        }
        let mut members = Vec::new();
        for p in input.participants {
            let body = format!(
                "Atendimento em grupo\n\n{} · {} min\n\n{}",
                day,
                input.duration,
                p.note.trim()
            );
            let record =
                self.insert_clinical_record(&p.patient_id.to_string(), user, None, &body, None)?;
            self.insert_audit_event(
                Some(user),
                "clinical_record.created",
                "clinical_record",
                Some(&record.id),
                "success",
                &json!({"patientId":p.patient_id}),
            )?;
            members.push(json!({"patientId":p.patient_id,"recordId":record.id}));
        }
        let data = json!({"series":input.series.trim(),"heldOn":day,"duration":input.duration,"objective":input.objective.trim(),"intervention":input.intervention.trim(),"plan":input.plan.trim(),"members":members,"author":author,"requestHash":hash});
        let count=tx.execute("INSERT INTO group_sessions(id,author_id,snapshot,created_at) VALUES(?1,?2,?3,?4) ON CONFLICT DO NOTHING",params![id,user,data.to_string(),Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Nanos,true)])?;
        if count != 1 {
            return Err(conflict());
        }
        self.insert_audit_event(
            Some(user),
            "group.created",
            "group",
            Some(&id),
            "success",
            &json!({}),
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn groups(&self, user: &str, before: Option<&str>) -> Result<Value, AppError> {
        let mut stmt=self.connection.prepare("SELECT p.patient_id FROM patient_professionals p JOIN users u ON u.id=p.professional_id WHERE u.id=?1 AND u.role='psychologist' AND u.status='active' AND p.scope='clinical'")?;
        let accessible = stmt
            .query_map([user], |row| row.get::<_, String>(0))?
            .collect::<Result<HashSet<_>, _>>()?;
        let mut history=self.connection.prepare("SELECT id,snapshot,created_at,COALESCE((SELECT MAX(version) FROM group_amendments WHERE session_id=g.id),0) FROM group_sessions g WHERE author_id=?1 AND (?2 IS NULL OR (created_at,id)<(SELECT created_at,id FROM group_sessions WHERE author_id=?1 AND id=?2)) ORDER BY created_at DESC,id DESC")?;
        let mut rows = history.query(params![user, before])?;
        let mut items = Vec::new();
        while let Some(row) = rows.next()? {
            let mut value = decode(&row.get::<_, String>(1)?)?;
            if !value["members"].as_array().is_some_and(|v| {
                v.len() >= 2
                    && v.iter().all(|m| {
                        m["patientId"]
                            .as_str()
                            .is_some_and(|id| accessible.contains(id))
                    })
            }) {
                continue;
            }
            value
                .as_object_mut()
                .ok_or_else(|| AppError::Internal("Sessão inválida.".into()))?
                .remove("requestHash");
            value["id"] = json!(row.get::<_, String>(0)?);
            value["createdAt"] = json!(row.get::<_, String>(2)?);
            value["revision"] = json!(row.get::<_, u32>(3)?);
            items.push(value);
            if items.len() == 21 {
                break;
            }
        }
        let next = if items.len() > 20 {
            items.pop();
            items[19]["id"].clone()
        } else {
            Value::Null
        };
        self.insert_audit_event(
            Some(user),
            "group.listed",
            "group",
            None,
            "success",
            &json!({"count":items.len()}),
        )?;
        Ok(json!({"items":items,"next":next}))
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GroupAmendInput {
    request_id: Uuid,
    expected_version: u32,
    reason: String,
    body: String,
}

impl Database {
    fn group_access(&self, user: &str, session: &str) -> Result<String, AppError> {
        let snapshot: Option<String> = self
            .connection
            .query_row(
                "SELECT snapshot FROM group_sessions WHERE id=?1 AND author_id=?2",
                params![session, user],
                |r| r.get(0),
            )
            .optional()?;
        let Some(snapshot) = snapshot else {
            self.insert_audit_event(
                Some(user),
                "group.access",
                "group",
                None,
                "denied",
                &json!({}),
            )?;
            return Err(AppError::NotFound);
        };
        let data = decode(&snapshot)?;
        let members = data["members"]
            .as_array()
            .filter(|v| v.len() >= 2)
            .ok_or(AppError::Forbidden)?;
        let mut author = String::new();
        for m in members {
            author = self.linked_author(
                user,
                m["patientId"].as_str().ok_or(AppError::Forbidden)?,
                "group",
            )?;
        }
        Ok(author)
    }

    pub fn group_amendments(
        &self,
        user: &str,
        session: &str,
        before: Option<u32>,
    ) -> Result<Value, AppError> {
        let tx = self.connection.unchecked_transaction()?;
        if let Err(err) = self.group_access(user, session) {
            tx.commit()?;
            return Err(err);
        }
        let mut items = Vec::new();
        {
            let mut stmt=tx.prepare("SELECT id,version,snapshot,created_at FROM group_amendments WHERE session_id=?1 AND (?2 IS NULL OR version<?2) ORDER BY version DESC LIMIT 21")?;
            let mut rows = stmt.query(params![session, before])?;
            while let Some(row) = rows.next()? {
                let data = decode(&row.get::<_, String>(2)?)?;
                items.push(json!({"id":row.get::<_,String>(0)?,"version":row.get::<_,u32>(1)?,"createdAt":row.get::<_,String>(3)?,"author":data["author"],"reason":data["reason"],"body":data["body"]}));
            }
        }
        let next = if items.len() > 20 {
            items.pop();
            items[19]["version"].clone()
        } else {
            Value::Null
        };
        self.insert_audit_event(
            Some(user),
            "group.amendments",
            "group",
            Some(session),
            "success",
            &json!({}),
        )?;
        tx.commit()?;
        Ok(json!({"items":items,"next":next}))
    }

    pub fn amend_group(
        &self,
        user: &str,
        session: &str,
        input: GroupAmendInput,
    ) -> Result<Value, AppError> {
        let invalid = || AppError::Validation("Confira o motivo e o texto do adendo.".into());
        let conflict = || {
            AppError::Conflict("Atualize o histórico e confira os adendos antes de salvar.".into())
        };
        let reason = input.reason.trim();
        let body = input.body.trim();
        if input.expected_version >= i32::MAX as u32
            || !(2..=500).contains(&reason.encode_utf16().count())
            || !(10..=6000).contains(&body.encode_utf16().count())
        {
            return Err(invalid());
        }
        let tx = self.connection.unchecked_transaction()?;
        let author = match self.group_access(user, session) {
            Ok(name) => name,
            Err(err) => {
                tx.commit()?;
                return Err(err);
            }
        };
        let id = input.request_id.to_string();
        let hash = hex::encode(Sha256::digest(
            serde_json::to_vec(&input).map_err(|_| invalid())?,
        ));
        let version = input.expected_version + 1;
        let previous: Option<String> = tx
            .query_row(
                "SELECT snapshot FROM group_amendments WHERE session_id=?1 AND id=?2",
                params![session, id],
                |r| r.get(0),
            )
            .optional()?;
        let event = if let Some(raw) = previous {
            if decode(&raw)?["requestHash"] != hash {
                return Err(conflict());
            }
            "group.amendment_replayed"
        } else {
            let data = json!({"author":author,"reason":reason,"body":body,"requestHash":hash});
            let count=tx.execute("INSERT INTO group_amendments(id,session_id,version,snapshot,created_at) SELECT ?1,?2,?3,?4,?5 WHERE ?3=(SELECT COALESCE(MAX(version),0)+1 FROM group_amendments WHERE session_id=?2) ON CONFLICT DO NOTHING",params![id,session,version,data.to_string(),Utc::now().to_rfc3339()])?;
            if count != 1 {
                return Err(conflict());
            }
            "group.amended"
        };
        self.insert_audit_event(
            Some(user),
            event,
            "group",
            Some(session),
            "success",
            &json!({"version":version}),
        )?;
        tx.commit()?;
        Ok(json!({"id":id,"version":version}))
    }
}
