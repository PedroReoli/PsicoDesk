use chrono::{Datelike, Duration, Local, TimeZone, Utc};
use rusqlite::params;

use super::Database;
use crate::application::authorization::{permits, Permission, Principal};
use crate::domain::models::{DashboardAppointment, Role};
use crate::{domain::models::DashboardReport, error::AppError};
use serde_json::{json, Value};

impl Database {
    pub fn attendance_report(
        &self,
        actor: &Principal,
        from: &str,
        to: &str,
    ) -> Result<Value, AppError> {
        if !matches!(actor.role, Role::Admin | Role::Owner | Role::Psychologist) {
            self.insert_audit_event(
                Some(&actor.user_id),
                "attendance.viewed",
                "reports",
                None,
                "denied",
                &json!({}),
            )?;
            return Err(AppError::Forbidden);
        }
        let invalid = || AppError::Validation("Informe um período de até 366 dias.".into());
        let start = chrono::DateTime::parse_from_rfc3339(from).map_err(|_| invalid())?;
        let end = chrono::DateTime::parse_from_rfc3339(to).map_err(|_| invalid())?;
        if end <= start || end - start > Duration::days(366) {
            return Err(invalid());
        }
        let professional = (actor.role == Role::Psychologist).then_some(actor.user_id.as_str());
        let mut stmt = self.connection.prepare(
            "SELECT a.professional_id,u.display_name,a.kind,a.status,count(*)
        FROM appointments a JOIN users u ON u.id=a.professional_id
        WHERE julianday(a.starts_at)>=julianday(?1) AND julianday(a.starts_at)<julianday(?2)
        AND (?3 IS NULL OR (a.professional_id=?3 AND EXISTS(SELECT 1 FROM patient_professionals p
            WHERE p.patient_id=a.patient_id AND p.professional_id=?3 AND p.scope='clinical')))
        GROUP BY a.professional_id,u.display_name,a.kind,a.status",
        )?;
        let items=stmt.query_map(params![from,to,professional],|row|Ok(json!({
        "professionalId":row.get::<_,String>(0)?,"professional":row.get::<_,String>(1)?,
        "kind":row.get::<_,String>(2)?,"status":row.get::<_,String>(3)?,"count":row.get::<_,i64>(4)?
      })))?.collect::<Result<Vec<_>,_>>()?;
        self.insert_audit_event(
            Some(&actor.user_id),
            "attendance.viewed",
            "reports",
            None,
            "success",
            &json!({}),
        )?;
        Ok(json!({"items":items}))
    }
    pub fn dashboard_report(&self, actor: &Principal) -> Result<DashboardReport, AppError> {
        let access = self.local_access(&actor.user_id)?;
        let visible = |module: &str| {
            access
                .as_ref()
                .map_or(true, |a| a.policy.allows(module, false))
        };
        let include_finance = visible("finance") && permits(&actor.role, Permission::ManageFinance);
        let schedule = visible("schedule") && permits(&actor.role, Permission::ManageSchedule);
        let professional_id = (actor.role == Role::Psychologist).then_some(actor.user_id.as_str());
        let local_now = Local::now();
        let month_start_local = Local
            .with_ymd_and_hms(local_now.year(), local_now.month(), 1, 0, 0, 0)
            .single()
            .ok_or_else(|| AppError::Internal("invalid local month".into()))?;
        let next_month = if local_now.month() == 12 {
            Local.with_ymd_and_hms(local_now.year() + 1, 1, 1, 0, 0, 0)
        } else {
            Local.with_ymd_and_hms(local_now.year(), local_now.month() + 1, 1, 0, 0, 0)
        }
        .single()
        .ok_or_else(|| AppError::Internal("invalid next month".into()))?;
        let day_start_local = Local
            .with_ymd_and_hms(
                local_now.year(),
                local_now.month(),
                local_now.day(),
                0,
                0,
                0,
            )
            .single()
            .ok_or_else(|| AppError::Internal("invalid local day".into()))?;
        let day_end_local = day_start_local + Duration::days(1);
        let month_start = month_start_local.with_timezone(&Utc).to_rfc3339();
        let month_end = next_month.with_timezone(&Utc).to_rfc3339();
        let day_start = day_start_local.with_timezone(&Utc).to_rfc3339();
        let day_end = day_end_local.with_timezone(&Utc).to_rfc3339();

        let revenue_this_month_minor = if include_finance {
            self.connection.query_row(
                "SELECT COALESCE(SUM(amount_minor),0) FROM payments WHERE paid_at>=?1 AND paid_at<?2",
                params![month_start, month_end], |row| row.get(0),
            )?
        } else {
            0
        };
        let pending_amount_minor = if include_finance {
            self.connection.query_row("SELECT COALESCE(SUM(c.amount_minor - COALESCE((SELECT SUM(p.amount_minor) FROM payments p WHERE p.charge_id=c.id),0)),0) FROM charges c WHERE c.status IN ('pending','overdue')", [], |row| row.get(0))?
        } else {
            0
        };
        if !schedule {
            self.insert_audit_event(
                Some(&actor.user_id),
                "dashboard.viewed",
                "reports",
                None,
                "success",
                &json!({}),
            )?;
            return Ok(DashboardReport {
                sessions_this_month: 0,
                active_patients: 0,
                revenue_this_month_minor,
                occupancy_percent: 0,
                pending_amount_minor,
                appointments_today: vec![],
            });
        }
        let active_patients = self.connection.query_row(
            "SELECT COUNT(*) FROM patients p WHERE p.status='active' AND (?1 IS NULL OR EXISTS(SELECT 1 FROM patient_professionals pp WHERE pp.patient_id=p.id AND pp.professional_id=?1 AND pp.scope='clinical'))",
            [professional_id],
            |row| row.get(0),
        )?;
        let scope="(?3 IS NULL OR (a.professional_id=?3 AND EXISTS(SELECT 1 FROM patient_professionals l WHERE l.patient_id=a.patient_id AND l.professional_id=?3 AND l.scope='clinical')))";
        let (scheduled_count,sessions_this_month):(i64,i64)=self.connection.query_row(&format!("SELECT COUNT(*),COUNT(CASE WHEN status='completed' THEN 1 END) FROM appointments a WHERE julianday(starts_at)>=julianday(?1) AND julianday(starts_at)<julianday(?2) AND status<>'cancelled' AND {scope}"),params![month_start,month_end,professional_id],|row|Ok((row.get(0)?,row.get(1)?)))?;
        let occupancy_percent = if scheduled_count == 0 {
            0
        } else {
            sessions_this_month * 100 / scheduled_count
        };
        let mut statement=self.connection.prepare(&format!("SELECT a.id,p.full_name,a.starts_at,a.status FROM appointments a JOIN patients p ON p.id=a.patient_id WHERE julianday(a.starts_at)>=julianday(?1) AND julianday(a.starts_at)<julianday(?2) AND {scope} ORDER BY julianday(a.starts_at)"))?;
        let appointments_today = statement
            .query_map(params![day_start, day_end, professional_id], |r| {
                Ok(DashboardAppointment {
                    id: r.get(0)?,
                    patient_name: r.get(1)?,
                    starts_at: r.get(2)?,
                    status: r.get(3)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        self.insert_audit_event(
            Some(&actor.user_id),
            "dashboard.viewed",
            "reports",
            None,
            "success",
            &json!({}),
        )?;
        Ok(DashboardReport {
            sessions_this_month,
            active_patients: if visible("patients") {
                active_patients
            } else {
                0
            },
            revenue_this_month_minor,
            occupancy_percent,
            pending_amount_minor,
            appointments_today,
        })
    }
}
