use super::Database;
use crate::error::AppError;
use chrono::{DateTime, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Draft {
    title: String,
    requester: String,
    recipient: String,
    purpose: String,
    place: String,
    body: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    nutrition: Option<NutritionPlan>,
    #[serde(skip_serializing_if = "Option::is_none")]
    validity: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    medical: Option<MedicalReport>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MedicalReport {
    identity_checked: bool,
    cpf: Option<String>,
    rqe: Option<String>,
    contact: String,
    address: String,
    started_on: chrono::NaiveDate,
    therapy: String,
    prognosis: String,
    diagnosis: Option<Diagnosis>,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Diagnosis {
    consent_id: Uuid,
    text: String,
    confirmed: bool,
}

fn valid_crm(registration: &str) -> bool {
    let value = registration
        .split_once(" · ")
        .map(|v| v.1.trim().to_ascii_uppercase())
        .unwrap_or_default();
    let Some(suffix) = value.strip_prefix("CRM") else {
        return false;
    };
    let suffix = suffix.strip_prefix(['-', ' ', '/']).unwrap_or(suffix);
    let Some(state) = suffix.get(..2) else {
        return false;
    };
    let rest = &suffix[2..];
    let number = rest.trim_start_matches([' ', '/', '-']);
    state.bytes().all(|c| c.is_ascii_uppercase())
        && number.len() < rest.len()
        && !number.is_empty()
        && number.bytes().all(|c| c.is_ascii_digit())
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct NutritionPlan {
    date: chrono::NaiveDate,
    time: String,
    energy: String,
    consistency: String,
    macros: String,
    micros: String,
    distribution: String,
    meals: Vec<Meal>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Meal {
    name: String,
    schedule: String,
    portions: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    alternatives: Option<String>,
}

impl NutritionPlan {
    fn valid(&self, registration: &str) -> bool {
        let crn = registration
            .split_once(" · ")
            .map(|v| v.1.trim().to_ascii_uppercase())
            .unwrap_or_default();
        let Some(number) = crn.strip_prefix("CRN") else {
            return false;
        };
        let region = number.trim_start_matches([' ', '-']);
        let after = region.trim_start_matches(|c: char| c.is_ascii_digit());
        let code = after.trim_start_matches([' ', '/', '.', '-']);
        region.len() > after.len()
            && after.len() > code.len()
            && code.starts_with(|c: char| c.is_ascii_digit())
            && self.date.to_string().len() == 10
            && !self.date.to_string().starts_with("0000")
            && self.date <= (Utc::now() + chrono::Duration::hours(14)).date_naive()
            && self.time.len() == 5
            && chrono::NaiveTime::parse_from_str(&self.time, "%H:%M").is_ok()
            && line(&self.energy, 120)
            && line(&self.consistency, 180)
            && valid_field(&self.macros, 2, 1000)
            && valid_field(&self.micros, 2, 1000)
            && valid_field(&self.distribution, 2, 500)
            && (1..=16).contains(&self.meals.len())
            && self.meals.iter().all(|m| {
                line(&m.name, 100)
                    && line(&m.schedule, 100)
                    && valid_field(&m.portions, 2, 1500)
                    && m.alternatives
                        .as_ref()
                        .map_or(true, |v| v.encode_utf16().count() <= 1000)
            })
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Delivery {
    received_by: String,
    authority: String,
    channel: String,
    delivered_at: DateTime<Utc>,
    reference: String,
    feedback: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    interview: Option<Interview>,
}

#[derive(Serialize, Deserialize)]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Interview {
    Held {
        occurred_at: DateTime<Utc>,
        participants: String,
    },
    Prevented {
        reason: String,
    },
}

fn psychological_report(title: &str) -> bool {
    matches!(title, "Relatório psicológico" | "Laudo psicológico")
}

#[derive(Serialize, Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ReportInput {
    Draft {
        request_id: Uuid,
        previous_id: Option<Uuid>,
        draft: Draft,
    },
    Review {
        request_id: Uuid,
        previous_id: Uuid,
        confirmed: bool,
    },
    Deliver {
        request_id: Uuid,
        previous_id: Uuid,
        confirmed: bool,
        delivery: Delivery,
    },
}

fn valid_field(text: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&text.trim().chars().count()) && text.chars().count() <= max
}
fn line(text: &str, max: usize) -> bool {
    valid_field(text, 2, max) && !text.contains(['\r', '\n'])
}
fn model_allowed(area: &str, title: &str) -> bool {
    match title {
        "Relatório de acompanhamento"
        | "Relatório multiprofissional"
        | "Encaminhamento e contrarreferência" => true,
        "Relatório psicológico" | "Laudo psicológico" | "Parecer psicológico" => {
            area == "Psicologia"
        }
        "Plano alimentar" | "Relatório nutricional" => area == "Nutrição",
        "Relatório farmacêutico" => area == "Farmácia",
        "Relatório de Fisioterapia" => area == "Fisioterapia",
        "Relatório de Terapia ocupacional" => area == "Terapia ocupacional",
        "Relatório médico circunstanciado" => matches!(area, "Medicina" | "Psiquiatria"),
        "Relatório fonoaudiológico" | "Laudo fonoaudiológico" | "Parecer fonoaudiológico" => {
            area == "Fonoaudiologia"
        }
        _ => false,
    }
}
fn conflict() -> AppError {
    AppError::Conflict("Etapa ou versão incompatível. Atualize os relatórios.".into())
}
fn invalid() -> AppError {
    AppError::Validation("Confira os campos, a data e a identificação profissional.".into())
}

const SELECT: &str =
    "SELECT r.snapshot,EXISTS(SELECT 1 FROM care_reports n WHERE n.previous_id=r.id)
 FROM care_reports r WHERE r.patient_id=?1 AND r.author_id=?2";
fn snapshot(row: &rusqlite::Row<'_>) -> rusqlite::Result<Value> {
    let mut value: Value = serde_json::from_str(&row.get::<_, String>(0)?)
        .map_err(|_| rusqlite::Error::InvalidQuery)?;
    if !value.is_object() {
        return Err(rusqlite::Error::InvalidQuery);
    }
    value["superseded"] = json!(row.get::<_, bool>(1)?);
    Ok(value)
}

impl Database {
    fn report_access(&self, patient: &str, author: &str) -> Result<(), AppError> {
        if !self.professional_can_access_patient(author, patient)? {
            self.insert_audit_event(
                Some(author),
                "report.access",
                "report",
                None,
                "denied",
                &json!({"patientId":uuid::Uuid::parse_str(patient).ok()}),
            )?;
            return Err(AppError::Forbidden);
        }
        Ok(())
    }

    pub fn care_reports(
        &self,
        patient: &str,
        author: &str,
        before: Option<&str>,
    ) -> Result<Value, AppError> {
        self.report_access(patient, author)?;
        let mut q=self.connection.prepare(&format!("{SELECT} AND (?3 IS NULL OR (r.created_at,r.id)<(SELECT created_at,id FROM care_reports WHERE patient_id=?1 AND author_id=?2 AND id=?3)) ORDER BY r.created_at DESC,r.id DESC LIMIT 26"))?;
        let mut items = q
            .query_map(params![patient, author, before], snapshot)?
            .collect::<Result<Vec<_>, _>>()?;
        let next = if items.len() > 25 {
            items.pop();
            items[24]["id"].clone()
        } else {
            Value::Null
        };
        self.insert_audit_event(
            Some(author),
            "report.listed",
            "patient",
            Some(patient),
            "success",
            &json!({}),
        )?;
        Ok(json!({"items":items,"next":next}))
    }

    fn report_by_id(
        &self,
        patient: &str,
        author: &str,
        id: &str,
    ) -> Result<Option<Value>, AppError> {
        Ok(self
            .connection
            .query_row(
                &format!("{SELECT} AND r.id=?3"),
                params![patient, author, id],
                snapshot,
            )
            .optional()?)
    }

    fn report_identity(&self, patient: &str, author: &str) -> Result<(Value, String), AppError> {
        let (name,registration):(String,Option<String>)=self.connection.query_row("SELECT display_name,professional_registration FROM users WHERE id=?1 AND role='psychologist' AND status='active'",[author],|row|Ok((row.get(0)?,row.get(1)?)))?;
        let registration = registration
            .filter(|v| !v.trim().is_empty())
            .ok_or_else(invalid)?;

        let person = self.find_patient(patient)?.ok_or(AppError::NotFound)?;
        let identity = json!({"patient":person.social_name.filter(|s|!s.trim().is_empty()).unwrap_or(person.full_name),
       "birthDate":person.birth_date,"author":format!("{name} · {registration}")});
        Ok((identity, registration))
    }
    fn check_medical_report(
        &self,
        patient: &str,
        registration: &str,
        draft: &Draft,
    ) -> Result<(), AppError> {
        if (draft.title == "Relatório médico circunstanciado") != draft.medical.is_some() {
            return Err(invalid());
        }
        let Some(m) = &draft.medical else {
            return Ok(());
        };
        if !valid_crm(registration) {
            return Err(AppError::Validation(
                "Confira o CRM no perfil. Use o formato CRM-UF número.".into(),
            ));
        }
        if !m.identity_checked
            || m.cpf
                .as_ref()
                .is_some_and(|s| s.len() != 11 || !s.bytes().all(|c| c.is_ascii_digit()))
            || m.rqe.as_ref().is_some_and(|s| !line(s, 80))
            || !line(&m.contact, 180)
            || !line(&m.address, 300)
            || !valid_field(&m.therapy, 2, 4000)
            || !valid_field(&m.prognosis, 2, 2000)
            || m.started_on.to_string().len() != 10
            || m.started_on.to_string().starts_with("0000")
            || m.started_on > (Utc::now() + chrono::Duration::hours(14)).date_naive()
        {
            return Err(invalid());
        }
        let Some(d) = &m.diagnosis else { return Ok(()) };
        if !d.confirmed || !line(&d.text, 500) {
            return Err(invalid());
        }
        let today = (Utc::now() - chrono::Duration::hours(3))
            .date_naive()
            .to_string();
        let active: bool = self.connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM (
         SELECT id,snapshot FROM consents WHERE patient_id=?1
         AND json_extract(snapshot,'$.purpose')='diagnosis'
         AND json_extract(snapshot,'$.recipient')=?2 AND json_extract(snapshot,'$.scope')=?3
         ORDER BY json_extract(snapshot,'$.decidedOn') DESC,created_at DESC,id DESC LIMIT 1
       ) c WHERE id=?4 AND json_extract(snapshot,'$.action')='grant'
         AND json_extract(snapshot,'$.decidedOn')<=?5
         AND COALESCE(json_extract(snapshot,'$.expiresOn'),?5)>=?5
         AND NOT EXISTS(SELECT 1 FROM consents r WHERE r.patient_id=?1 AND r.revokes=c.id))",
            params![
                patient,
                draft.recipient.trim(),
                draft.purpose.trim(),
                d.consent_id.to_string(),
                today
            ],
            |r| r.get(0),
        )?;
        if !active {
            return Err(AppError::Conflict(
                "Confira a autorização vigente para o diagnóstico, o destinatário e a finalidade."
                    .into(),
            ));
        }
        Ok(())
    }
    fn check_report_identity(
        &self,
        patient: &str,
        author: &str,
        value: &Value,
    ) -> Result<(), AppError> {
        if psychological_report(value["draft"]["title"].as_str().unwrap_or_default())
            && value["draft"]["validity"].as_str().is_none()
        {
            return Err(AppError::Conflict("Crie uma nova versão e indique a validade do conteúdo antes de revisar ou imprimir.".into()));
        }
        let (current, registration) = self.report_identity(patient, author)?;
        if value["draft"]["title"] == "Relatório médico circunstanciado" {
            let draft: Draft =
                serde_json::from_value(value["draft"].clone()).map_err(|_| invalid())?;
            self.check_medical_report(patient, &registration, &draft)?;
        }
        if ["author", "patient", "birthDate"]
            .iter()
            .any(|key| current[*key] != value[*key])
        {
            return Err(AppError::Conflict(
                "A identificação mudou. Crie uma nova versão antes de revisar ou imprimir.".into(),
            ));
        }
        Ok(())
    }

    pub fn print_report(&self, patient: &str, author: &str, id: &str) -> Result<Value, AppError> {
        self.report_access(patient, author)?;
        let value = self
            .report_by_id(patient, author, id)?
            .ok_or(AppError::NotFound)?;
        if value["superseded"] != false || value["action"] != "review" {
            return Err(conflict());
        }
        self.check_report_identity(patient, author, &value)?;
        self.insert_audit_event(
            Some(author),
            "report.print_requested",
            "report",
            Some(id),
            "success",
            &json!({}),
        )?;
        Ok(value)
    }

    pub fn change_report(
        &self,
        patient: &str,
        author: &str,
        input: ReportInput,
    ) -> Result<(), AppError> {
        self.report_access(patient, author)?;
        let tx = self.connection.unchecked_transaction()?;
        let (id, parent, action) = match &input {
            ReportInput::Draft {
                request_id,
                previous_id,
                ..
            } => (*request_id, *previous_id, "draft"),
            ReportInput::Review {
                request_id,
                previous_id,
                ..
            } => (*request_id, Some(*previous_id), "review"),
            ReportInput::Deliver {
                request_id,
                previous_id,
                ..
            } => (*request_id, Some(*previous_id), "deliver"),
        };
        let id = id.to_string();
        let parent = parent.map(|uuid| uuid.to_string());
        let hash = hex::encode(Sha256::digest(
            serde_json::to_vec(&input).map_err(|_| invalid())?,
        ));
        if let Some(existing) = self.report_by_id(patient, author, &id)? {
            if existing["requestHash"] != hash {
                return Err(conflict());
            }
            self.insert_audit_event(
                Some(author),
                "report.replayed",
                "report",
                Some(&id),
                "success",
                &json!({}),
            )?;
            tx.commit()?;
            return Ok(());
        }
        let mut data = match &parent {
            Some(previous) => self
                .report_by_id(patient, author, previous)?
                .ok_or(AppError::NotFound)?,
            None => json!({}),
        };
        if data["superseded"] == true || data["action"] == "deliver" {
            return Err(conflict());
        }
        let now = Utc::now();
        match input {
            ReportInput::Draft { draft, .. } => {
                let (identity, registration) = self.report_identity(patient, author)?;
                let area = registration
                    .split_once(" · ")
                    .map(|v| v.0)
                    .unwrap_or("Psicologia");
                if (draft.title == "Plano alimentar") != draft.nutrition.is_some()
                    || draft
                        .nutrition
                        .as_ref()
                        .is_some_and(|plan| !plan.valid(&registration))
                {
                    return Err(AppError::Validation(
                        "Confira o plano alimentar e o CRN com região e número no perfil.".into(),
                    ));
                }
                if psychological_report(&draft.title) != draft.validity.is_some()
                    || draft.validity.as_ref().is_some_and(|v| !line(v, 500))
                {
                    return Err(invalid());
                }
                if !model_allowed(area, &draft.title)
                    || !line(&draft.requester, 180)
                    || !line(&draft.recipient, 180)
                    || !line(&draft.purpose, 500)
                    || !line(&draft.place, 160)
                    || !valid_field(&draft.body, 20, 30000)
                {
                    return Err(invalid());
                }
                self.check_medical_report(patient, &registration, &draft)?;
                let version = data["version"].as_u64().unwrap_or(0) + 1;
                data = identity;
                data["version"] = json!(version);
                data["draft"] = json!(draft);
            }
            ReportInput::Review { confirmed, .. } => {
                self.check_report_identity(patient, author, &data)?;
                if !confirmed || data["action"] != "draft" {
                    return Err(conflict());
                }
            }
            ReportInput::Deliver {
                confirmed,
                delivery,
                ..
            } => {
                if !confirmed || data["action"] != "review" {
                    return Err(conflict());
                }
                let reviewed =
                    DateTime::parse_from_rfc3339(data["createdAt"].as_str().ok_or_else(invalid)?)
                        .map_err(|_| invalid())?;
                let requires_interview =
                    psychological_report(data["draft"]["title"].as_str().ok_or_else(invalid)?);
                match &delivery.interview {
                    Some(Interview::Held {
                        occurred_at,
                        participants,
                    }) if requires_interview
                        && *occurred_at <= delivery.delivered_at
                        && line(participants, 300) => {}
                    Some(Interview::Prevented { reason })
                        if requires_interview && valid_field(reason, 10, 2000) => {}
                    None if !requires_interview => {}
                    _ => {
                        return Err(AppError::Validation(
                            "Confira os dados da entrevista devolutiva e a data da entrega.".into(),
                        ))
                    }
                }
                if delivery.delivered_at < reviewed
                    || delivery.delivered_at > now
                    || !line(&delivery.received_by, 180)
                    || !line(&delivery.authority, 500)
                    || !line(&delivery.reference, 500)
                    || !valid_field(&delivery.feedback, 2, 2000)
                    || !matches!(
                        delivery.channel.as_str(),
                        "Presencial" | "Canal eletrônico seguro" | "Outro meio autorizado"
                    )
                {
                    return Err(invalid());
                }
                data["delivery"] = json!(delivery);
            }
        }
        let created = now.to_rfc3339_opts(chrono::SecondsFormat::Nanos, true);
        data["id"] = json!(id);
        data["previousId"] = json!(parent);
        data["createdAt"] = json!(created);
        data["action"] = json!(action);
        data["requestHash"] = json!(hash);
        tx.execute("INSERT INTO care_reports(id,patient_id,author_id,previous_id,snapshot,created_at) VALUES(?1,?2,?3,?4,?5,?6)",params![id,patient,author,parent,data.to_string(),created])?;
        self.insert_audit_event(
            Some(author),
            &format!("report.{action}"),
            "report",
            Some(&id),
            "success",
            &json!({}),
        )?;
        tx.commit()?;
        Ok(())
    }
}
