use super::Database;
use crate::error::AppError;
use chrono::{NaiveDate, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FollowQuery {
    patient_id: Option<String>,
    task_id: Option<String>,
    after: Option<String>,
    state: Option<String>,
    mine: Option<String>,
    due_from: Option<String>,
    due_to: Option<String>,
    unavailable: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    tag = "action",
    deny_unknown_fields
)]
pub enum FollowInput {
    Create {
        request_id: Uuid,
        kind: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        goal: Option<CareGoal>,
        #[serde(skip_serializing_if = "Option::is_none")]
        destination: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        requested_on: Option<NaiveDate>,
        description: String,
        assignee_id: String,
        due_date: NaiveDate,
    },
    Update {
        request_id: Uuid,
        previous_id: Uuid,
        progress: String,
        assignee_id: String,
        due_date: NaiveDate,
    },
    Assess {
        request_id: Uuid,
        previous_id: Uuid,
        assessment: Assessment,
        progress: String,
        due_date: NaiveDate,
    },
    Accept {
        request_id: Uuid,
        previous_id: Uuid,
        progress: String,
    },
    Correct {
        request_id: Uuid,
        previous_id: Uuid,
        progress: String,
        result: ExamResult,
    },
    Receive {
        request_id: Uuid,
        previous_id: Uuid,
        progress: String,
        result: ExamResult,
    },
    Attempt {
        request_id: Uuid,
        previous_id: Uuid,
        progress: String,
        attempt: ContactAttempt,
    },
    Review {
        request_id: Uuid,
        previous_id: Uuid,
        progress: String,
        reviewed_on: NaiveDate,
    },
    Done {
        #[serde(skip_serializing_if = "Option::is_none")]
        assessment: Option<Assessment>,
        #[serde(skip_serializing_if = "Option::is_none")]
        communication: Option<ExamCommunication>,
        #[serde(skip_serializing_if = "Option::is_none")]
        reply: Option<ReferralReply>,
        request_id: Uuid,
        previous_id: Uuid,
        progress: String,
    },
    Cancelled {
        request_id: Uuid,
        previous_id: Uuid,
        progress: String,
    },
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReferralReply {
    source: String,
    received_on: NaiveDate,
    continuity: String,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExamResult {
    source: String,
    reference: String,
    received_on: NaiveDate,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ContactAttempt {
    attempted_on: NaiveDate,
    channel: String,
    reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    escalated_to: Option<String>,
    next_on: NaiveDate,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExamCommunication {
    recipient: String,
    channel: String,
    communicated_on: NaiveDate,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CareGoal {
    agreed_on: NaiveDate,
    priority: String,
    indicator: String,
    baseline: String,
    target: String,
    actions: String,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Assessment {
    assessed_on: NaiveDate,
    observed: String,
    outcome: String,
}

fn advance_goal(record: &mut Value, input: &FollowInput, author: &str) -> Result<(), AppError> {
    let error = || {
        AppError::Validation(
            "Confira a meta, o resultado da avaliação e as datas do acompanhamento.".into(),
        )
    };
    if let FollowInput::Create {
        kind,
        goal,
        due_date,
        ..
    } = input
    {
        if (kind == "goal") != goal.is_some() {
            return Err(error());
        }
        if let Some(g) = goal {
            validate_day(g.agreed_on, None)?;
            if due_date < &g.agreed_on
                || due_date.to_string().len() != 10
                || ![&g.priority, &g.indicator, &g.baseline, &g.target]
                    .iter()
                    .all(|s| valid_text(s, 500))
                || !valid_text(&g.actions, 2000)
            {
                return Err(error());
            }
            record["goal"] = json!({"agreedOn":g.agreed_on,"priority":g.priority.trim(),"indicator":g.indicator.trim(),"baseline":g.baseline.trim(),"target":g.target.trim(),"actions":g.actions.trim()});
            record["reviewCount"] = json!(0);
        }
        return Ok(());
    }
    let earliest = record["assessment"]["assessedOn"]
        .as_str()
        .or_else(|| record["goal"]["agreedOn"].as_str());
    let (assessment, progress, closing) = match input {
        FollowInput::Update { due_date, .. } => {
            if let Some(day) = earliest {
                let due = due_date.to_string();
                if due.len() != 10 || due.as_str() < day {
                    return Err(error());
                }
            }
            return Ok(());
        }
        FollowInput::Assess {
            assessment,
            progress,
            due_date,
            ..
        } => {
            if due_date < &assessment.assessed_on || due_date.to_string().len() != 10 {
                return Err(error());
            }
            (assessment, progress, false)
        }
        FollowInput::Done {
            assessment,
            progress,
            ..
        } => {
            if assessment.is_some() != earliest.is_some() {
                return Err(error());
            }
            let Some(value) = assessment else {
                return Ok(());
            };
            (value, progress, true)
        }
        _ => return Ok(()),
    };
    validate_day(assessment.assessed_on, Some(earliest.ok_or_else(error)?))?;
    let valid = if closing {
        matches!(
            assessment.outcome.as_str(),
            "achieved" | "partial" | "unmet"
        )
    } else {
        matches!(
            assessment.outcome.as_str(),
            "progressing" | "stable" | "regressed"
        )
    };
    if !valid || !valid_text(&assessment.observed, 1000) {
        return Err(error());
    }
    record["assessment"] = json!({"assessedOn":assessment.assessed_on,"observed":assessment.observed.trim(),"outcome":assessment.outcome});
    record["reviewer"] = json!(author);
    record["nextSteps"] = json!(progress.trim());
    record["reviewCount"] = json!(record["reviewCount"].as_u64().unwrap_or(0) + 1);
    Ok(())
}

fn validate_day(day: NaiveDate, earliest: Option<&str>) -> Result<(), AppError> {
    let iso = day.to_string();
    if iso.len() != 10
        || iso.starts_with("0000")
        || day > (Utc::now() + chrono::Duration::hours(14)).date_naive()
        || earliest.is_some_and(|v| iso.as_str() < v)
    {
        return Err(invalid());
    }
    Ok(())
}

fn advance_exam(record: &mut Value, input: &FollowInput, author: &str) -> Result<(), AppError> {
    match input {
        FollowInput::Create {
            kind, requested_on, ..
        } => {
            if (kind == "exam") != requested_on.is_some() {
                return Err(invalid());
            }
            if let Some(d) = requested_on {
                validate_day(*d, None)?;
                record["exam"] = json!({"requestedOn":d});
            }
        }
        FollowInput::Correct { result, .. } | FollowInput::Receive { result, .. } => {
            let exam = &record["exam"];
            let corrected = matches!(input, FollowInput::Correct { .. });
            let start = if corrected {
                exam["attempt"]["attemptedOn"]
                    .as_str()
                    .or_else(|| exam["review"]["reviewedOn"].as_str())
                    .or_else(|| exam["result"]["receivedOn"].as_str())
            } else {
                exam["requestedOn"].as_str()
            }
            .ok_or_else(invalid)?;
            validate_day(result.received_on, Some(start))?;
            if corrected != exam["result"].is_object()
                || !valid_text(&result.source, 200)
                || !valid_text(&result.reference, 300)
            {
                return Err(invalid());
            }
            if let Some(map) = record["exam"].as_object_mut() {
                for key in [
                    "review",
                    "attempt",
                    "attemptCount",
                    "attemptedBy",
                    "nextStep",
                ] {
                    map.remove(key);
                }
            }
            record["exam"]["result"] = json!({"source":result.source.trim(),"reference":result.reference.trim(),"receivedOn":result.received_on});
        }
        FollowInput::Review {
            reviewed_on,
            progress,
            ..
        } => {
            let exam = &record["exam"];
            let received = exam["result"]["receivedOn"].as_str().ok_or_else(invalid)?;
            validate_day(*reviewed_on, Some(received))?;
            if !exam["review"].is_null() {
                return Err(invalid());
            }
            record["exam"]["review"] =
                json!({"reviewer":author,"reviewedOn":reviewed_on,"plan":progress.trim()});
        }
        FollowInput::Attempt {
            attempt: a,
            progress,
            ..
        } => {
            let exam = &record["exam"];
            let reviewed = exam["review"]["reviewedOn"].as_str().ok_or_else(invalid)?;
            validate_day(
                a.attempted_on,
                Some(exam["attempt"]["attemptedOn"].as_str().unwrap_or(reviewed)),
            )?;
            if a.next_on < a.attempted_on
                || a.next_on.to_string().len() != 10
                || !matches!(
                    a.reason.as_str(),
                    "unanswered" | "invalid" | "unconfirmed" | "other"
                )
                || !valid_text(&a.channel, 120)
                || a.escalated_to.as_ref().is_some_and(|v| !valid_text(v, 200))
            {
                return Err(invalid());
            }
            let count = exam["attemptCount"].as_u64().unwrap_or(0) + 1;
            let mut payload = json!({"attemptedOn":a.attempted_on,"reason":a.reason,"channel":a.channel.trim(),"nextOn":a.next_on});
            if let Some(person) = &a.escalated_to {
                payload["escalatedTo"] = json!(person.trim());
            }
            record["exam"]["attempt"] = payload;
            record["exam"]["attemptCount"] = json!(count);
            record["exam"]["attemptedBy"] = json!(author);
            record["exam"]["nextStep"] = json!(progress.trim());
        }
        FollowInput::Done { communication, .. } => {
            if record["exam"].is_object() != communication.is_some() {
                return Err(invalid());
            }
            if let Some(c) = communication {
                let reviewed = record["exam"]["review"]["reviewedOn"]
                    .as_str()
                    .ok_or_else(invalid)?;
                validate_day(
                    c.communicated_on,
                    Some(
                        record["exam"]["attempt"]["attemptedOn"]
                            .as_str()
                            .unwrap_or(reviewed),
                    ),
                )?;
                if !valid_text(&c.recipient, 200) || !valid_text(&c.channel, 120) {
                    return Err(invalid());
                }
                record["exam"]["communication"] = json!({"recipient":c.recipient.trim(),"channel":c.channel.trim(),"communicatedOn":c.communicated_on});
            }
        }
        _ => {}
    }
    Ok(())
}

fn valid_text(value: &str, max: usize) -> bool {
    (2..=max).contains(&value.trim().encode_utf16().count())
}

const TEAM: &str = "SELECT u.id,u.display_name,u.professional_registration FROM users u
 JOIN patient_professionals l ON l.professional_id=u.id AND l.scope='clinical'
 LEFT JOIN local_role_members m ON m.user_id=u.id
 LEFT JOIN local_roles r ON r.id=m.role_id
 WHERE u.role='psychologist' AND u.status='active'
 AND (m.user_id IS NULL OR (r.base=u.role AND json_extract(r.policy_json,'$.records')='write'))";

fn conflict() -> AppError {
    AppError::Conflict("A pendência mudou. Atualize a lista.".into())
}
fn invalid() -> AppError {
    AppError::Validation("Confira a ação, o prazo e o responsável vinculado.".into())
}
fn decode(value: &str) -> Result<Value, AppError> {
    serde_json::from_str::<Value>(value)
        .ok()
        .filter(|v| v.is_object())
        .ok_or_else(|| AppError::Internal("Histórico inválido.".into()))
}

impl Database {
    fn require_follow_access(&self, user: &str, patient: Option<&str>) -> Result<String, AppError> {
        let name:Option<String>=self.connection.query_row("SELECT display_name FROM users WHERE id=?1 AND role='psychologist' AND status='active' AND (?2 IS NULL OR EXISTS(SELECT 1 FROM patient_professionals WHERE patient_id=?2 AND professional_id=?1 AND scope='clinical'))",params![user,patient],|row|row.get(0)).optional()?;
        match name {
            Some(value) => Ok(value),
            None => {
                self.insert_audit_event(
                    Some(user),
                    "followup.access",
                    "followup",
                    None,
                    "denied",
                    &json!({"patientId":patient.and_then(|id|uuid::Uuid::parse_str(id).ok())}),
                )?;
                Err(AppError::Forbidden)
            }
        }
    }

    pub fn follow_up_team(&self, user: &str, patient: &str) -> Result<Vec<Value>, AppError> {
        self.require_follow_access(user, Some(patient))?;
        let mut stmt = self.connection.prepare(&format!(
            "{TEAM} AND l.patient_id=?1 ORDER BY u.display_name,u.id"
        ))?;
        let rows=stmt.query_map([patient],|row|Ok(json!({"id":row.get::<_,String>(0)?,"name":row.get::<_,String>(1)?,"registration":row.get::<_,Option<String>>(2)?})))?.collect::<Result<Vec<_>,_>>()?;
        self.insert_audit_event(
            Some(user),
            "followup.team",
            "patient",
            Some(patient),
            "success",
            &json!({}),
        )?;
        Ok(rows)
    }

    pub fn follow_ups(&self, user: &str, q: FollowQuery) -> Result<Value, AppError> {
        self.require_follow_access(user, q.patient_id.as_deref())?;
        let open = match q.state.as_deref() {
            None | Some("open") => true,
            Some("closed") => false,
            _ => return Err(invalid()),
        };
        if q.task_id.is_some() && q.patient_id.is_none() {
            return Err(invalid());
        }
        let mine = match q.mine.as_deref() {
            None | Some("false") => false,
            Some("true") => true,
            _ => return Err(invalid()),
        };
        let unavailable = match q.unavailable.as_deref() {
            None => false,
            Some("true") if open => true,
            _ => return Err(invalid()),
        };
        for day in [q.due_from.as_deref(), q.due_to.as_deref()]
            .into_iter()
            .flatten()
        {
            if day.len() != 10
                || day.starts_with("0000")
                || day.parse::<NaiveDate>().map_err(|_| invalid())?.to_string() != day
            {
                return Err(invalid());
            }
        }
        if matches!((&q.due_from,&q.due_to),(Some(start),Some(end)) if start>end)
            || (q.task_id.is_some() && (q.due_from.is_some() || q.due_to.is_some() || unavailable))
        {
            return Err(invalid());
        }
        let mut stmt=self.connection.prepare(&format!(
    "WITH queue AS (
     SELECT f.snapshot,coalesce(nullif(p.social_name,''),p.full_name) AS patient_name,
     EXISTS({TEAM} AND l.patient_id=f.patient_id AND u.id=f.assignee_id) AS available,
     f.due_date,f.id
     FROM follow_ups f JOIN patients p ON p.id=f.patient_id
     JOIN patient_professionals l ON l.patient_id=f.patient_id AND l.professional_id=?1 AND l.scope='clinical'
     WHERE (?2 IS NULL OR f.patient_id=?2)
     AND ((?3 IS NOT NULL AND f.task_id=?3) OR (?3 IS NULL
       AND NOT EXISTS(SELECT 1 FROM follow_ups n WHERE n.previous_id=f.id)
       AND (f.state='open')=?4 AND (NOT ?5 OR f.assignee_id=?1)))
     AND (?6 IS NULL OR (f.due_date,f.id)>(SELECT c.due_date,c.id FROM follow_ups c
       JOIN patient_professionals a ON a.patient_id=c.patient_id AND a.professional_id=?1 AND a.scope='clinical' WHERE c.id=?6))
     AND (?7 IS NULL OR f.due_date>=?7) AND (?8 IS NULL OR f.due_date<=?8))
     SELECT snapshot,patient_name,available FROM queue WHERE NOT ?9 OR NOT available
     ORDER BY due_date,id LIMIT 51"))?;
        let rows = stmt.query_map(
            params![
                user,
                q.patient_id,
                q.task_id,
                open,
                mine,
                q.after,
                q.due_from,
                q.due_to,
                unavailable
            ],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, bool>(2)?,
                ))
            },
        )?;
        let mut items = Vec::new();
        for row in rows {
            let (data, patient, available) = row?;
            let mut value = decode(&data)?;
            if let Some(object) = value.as_object_mut() {
                object.remove("requestHash");
            }
            value["patient"] = json!(patient);
            value["available"] = json!(available);
            items.push(value);
        }
        let next = if items.len() > 50 {
            items.pop();
            items[49]["id"].clone()
        } else {
            Value::Null
        };
        let action = if q.task_id.is_some() {
            "followup.history"
        } else {
            "followup.listed"
        };
        self.insert_audit_event(
            Some(user),
            action,
            "patient",
            q.patient_id.as_deref(),
            "success",
            &json!({"count":items.len(),"patientIds":items.iter().filter_map(|i|i["patientId"].as_str()).collect::<std::collections::BTreeSet<_>>()}),
        )?;
        Ok(json!({"items":items,"next":next}))
    }

    pub fn change_follow_up(
        &self,
        user: &str,
        patient: &str,
        input: FollowInput,
    ) -> Result<(), AppError> {
        let author = self.require_follow_access(user, Some(patient))?;
        let (request, previous, text, action) = match &input {
            FollowInput::Create {
                request_id,
                description,
                ..
            } => (*request_id, None, description, "create"),
            FollowInput::Update {
                request_id,
                previous_id,
                progress,
                ..
            } => (*request_id, Some(*previous_id), progress, "update"),
            FollowInput::Assess {
                request_id,
                previous_id,
                progress,
                ..
            } => (*request_id, Some(*previous_id), progress, "assess"),
            FollowInput::Correct {
                request_id,
                previous_id,
                progress,
                ..
            } => (*request_id, Some(*previous_id), progress, "correct"),
            FollowInput::Receive {
                request_id,
                previous_id,
                progress,
                ..
            } => (*request_id, Some(*previous_id), progress, "receive"),
            FollowInput::Attempt {
                request_id,
                previous_id,
                progress,
                ..
            } => (*request_id, Some(*previous_id), progress, "attempt"),
            FollowInput::Review {
                request_id,
                previous_id,
                progress,
                ..
            } => (*request_id, Some(*previous_id), progress, "review"),
            FollowInput::Accept {
                request_id,
                previous_id,
                progress,
            } => (*request_id, Some(*previous_id), progress, "accept"),
            FollowInput::Done {
                request_id,
                previous_id,
                progress,
                ..
            } => (*request_id, Some(*previous_id), progress, "done"),
            FollowInput::Cancelled {
                request_id,
                previous_id,
                progress,
            } => (*request_id, Some(*previous_id), progress, "cancelled"),
        };
        if !valid_text(text, 2000) {
            return Err(invalid());
        }
        let id = request.to_string();
        let previous = previous.map(|v| v.to_string());
        let hash = hex::encode(Sha256::digest(
            serde_json::to_vec(&input).map_err(|_| invalid())?,
        ));
        let tx = self.connection.unchecked_transaction()?;
        let existing: Option<String> = tx
            .query_row(
                "SELECT snapshot FROM follow_ups WHERE id=?1 AND patient_id=?2 AND author_id=?3",
                params![id, patient, user],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(data) = existing {
            if decode(&data)?["requestHash"] != hash {
                return Err(conflict());
            }
            self.insert_audit_event(
                Some(user),
                "followup.replayed",
                "followup",
                Some(&id),
                "success",
                &json!({}),
            )?;
            tx.commit()?;
            return Ok(());
        }
        let mut data = if let Some(parent) = &previous {
            let prior:Option<(String,bool)>=tx.query_row("SELECT snapshot,state='open' AND NOT EXISTS(SELECT 1 FROM follow_ups n WHERE n.previous_id=f.id) FROM follow_ups f WHERE f.patient_id=?1 AND f.id=?2",params![patient,parent],|r|Ok((r.get(0)?,r.get(1)?))).optional()?;
            let (snapshot, current) = prior.ok_or(AppError::NotFound)?;
            if !current {
                return Err(conflict());
            }
            let mut old = decode(&snapshot)?;
            if matches!(
                action,
                "done" | "attempt" | "accept" | "receive" | "review" | "correct" | "assess"
            ) && old["assigneeId"] != user
            {
                self.insert_audit_event(
                    Some(user),
                    &format!("followup.{action}"),
                    "followup",
                    Some(parent),
                    "denied",
                    &json!({}),
                )?;
                tx.commit()?;
                return Err(AppError::Forbidden);
            }
            let structured = old["destination"].is_string();
            match &input {
                FollowInput::Accept { .. } => {
                    if !structured || old["accepted"] != false {
                        return Err(invalid());
                    }
                    old["accepted"] = json!(true);
                }
                FollowInput::Update { assignee_id, .. }
                    if structured && old["assigneeId"] != assignee_id.as_str() =>
                {
                    old["accepted"] = json!(false);
                }
                FollowInput::Done { reply, .. } => {
                    if structured != reply.is_some() {
                        return Err(invalid());
                    }
                    if let Some(r) = reply {
                        let d = r.received_on;
                        if old["accepted"] != true
                            || !valid_text(&r.source, 200)
                            || !valid_text(&r.continuity, 2000)
                            || d.to_string().len() != 10
                            || d.to_string().starts_with("0000")
                            || d > (Utc::now() + chrono::Duration::hours(14)).date_naive()
                        {
                            return Err(invalid());
                        }
                        old["reply"] = json!({"source":r.source.trim(),"receivedOn":d,"continuity":r.continuity.trim()});
                    }
                }
                _ => {}
            }
            old["progress"] = json!(text.trim());
            old["version"] = json!(old["version"].as_u64().ok_or_else(invalid)? + 1);
            old
        } else {
            let FollowInput::Create {
                kind, destination, ..
            } = &input
            else {
                return Err(invalid());
            };
            if !matches!(
                kind.as_str(),
                "exam" | "goal" | "return" | "referral" | "review" | "feedback" | "other"
            ) {
                return Err(invalid());
            }
            let mut record = json!({"kind":kind,"description":text.trim(),"version":1,"taskId":id});
            if (kind == "referral") != destination.is_some() {
                return Err(invalid());
            }
            if let Some(value) = destination {
                if !valid_text(value, 200) {
                    return Err(invalid());
                }
                record["destination"] = json!(value.trim());
                record["accepted"] = json!(false);
            }
            record
        };
        advance_goal(&mut data, &input, &author)?;
        advance_exam(&mut data, &input, &author)?;
        let state = match input {
            FollowInput::Create {
                assignee_id,
                due_date,
                ..
            }
            | FollowInput::Update {
                assignee_id,
                due_date,
                ..
            } => {
                let name: String = tx
                    .query_row(
                        &format!("{TEAM} AND l.patient_id=?1 AND u.id=?2"),
                        params![patient, assignee_id],
                        |r| r.get(1),
                    )
                    .optional()?
                    .ok_or_else(invalid)?;
                data["assignee"] = json!(name);
                data["assigneeId"] = json!(assignee_id);
                data["dueDate"] = json!(due_date);
                "open"
            }
            FollowInput::Assess { due_date, .. } => {
                data["dueDate"] = json!(due_date);
                "open"
            }
            FollowInput::Accept { .. }
            | FollowInput::Attempt { .. }
            | FollowInput::Review { .. }
            | FollowInput::Receive { .. }
            | FollowInput::Correct { .. } => "open",
            _ => action,
        };
        let now = Utc::now().to_rfc3339();
        data["state"] = json!(state);
        data["action"] = json!(action);
        data["author"] = json!(author);
        data["createdAt"] = json!(now);
        data["requestHash"] = json!(hash);
        data["patientId"] = json!(patient);
        data["id"] = json!(id);
        let count=tx.execute("INSERT INTO follow_ups(id,patient_id,author_id,assignee_id,task_id,previous_id,due_date,state,snapshot,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10) ON CONFLICT DO NOTHING",
     params![id,patient,user,data["assigneeId"].as_str(),data["taskId"].as_str(),previous,data["dueDate"].as_str(),state,data.to_string(),now])?;
        if count != 1 {
            return Err(conflict());
        }
        self.insert_audit_event(
            Some(user),
            &format!("followup.{action}"),
            "followup",
            Some(&id),
            "success",
            &json!({}),
        )?;
        tx.commit()?;
        Ok(())
    }
}
