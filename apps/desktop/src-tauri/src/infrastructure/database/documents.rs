use crate::application::authorization::Permission;
use chrono::Utc;
use rusqlite::{params, OptionalExtension, Row};
use serde_json::json;
use uuid::Uuid;

use super::Database;
use crate::{
    domain::models::{Document, RegisterDocumentInput},
    error::AppError,
};

impl Database {
    pub(crate) fn check_document_patient(
        &self,
        user: &str,
        patient: Option<&str>,
        action: &str,
    ) -> Result<(), AppError> {
        if self
            .linked_scope(user, Permission::ManageDocuments, action, "document")?
            .is_some()
        {
            if let Some(patient) = patient {
                if self.professional_can_access_patient(user, patient)? {
                    return Ok(());
                }
            }
            return self.deny_resource(user, action, "document");
        }
        Ok(())
    }
    pub fn list_documents(
        &self,
        patient_id: Option<&str>,
        user: &str,
    ) -> Result<Vec<Document>, AppError> {
        let items = if self
            .linked_scope(
                user,
                Permission::ManageDocuments,
                "document.listed",
                "document",
            )?
            .is_some()
        {
            self.list_documents_for_professional(user, patient_id)?
        } else {
            self.list_documents_unscoped(patient_id)?
        };
        self.insert_audit_event(
            Some(user),
            "document.listed",
            "document",
            None,
            "success",
            &json!({"count":items.len()}),
        )?;
        Ok(items)
    }

    fn list_documents_unscoped(&self, patient_id: Option<&str>) -> Result<Vec<Document>, AppError> {
        let mut statement = self.connection.prepare(
            "SELECT d.id, d.patient_id, p.full_name, d.title, d.document_type, d.template_version, d.encrypted_path, d.checksum, d.created_at FROM documents d LEFT JOIN patients p ON p.id=d.patient_id WHERE (?1 IS NULL OR d.patient_id=?1) ORDER BY d.created_at DESC LIMIT 500"
        )?;
        let rows = statement.query_map([patient_id], document_from_row)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    fn list_documents_for_professional(
        &self,
        professional_id: &str,
        patient_id: Option<&str>,
    ) -> Result<Vec<Document>, AppError> {
        let mut statement = self.connection.prepare("SELECT d.id,d.patient_id,p.full_name,d.title,d.document_type,d.template_version,d.encrypted_path,d.checksum,d.created_at FROM documents d LEFT JOIN patients p ON p.id=d.patient_id WHERE d.patient_id IS NOT NULL AND EXISTS(SELECT 1 FROM patient_professionals pp WHERE pp.patient_id=d.patient_id AND pp.professional_id=?1 AND pp.scope='clinical') AND (?2 IS NULL OR d.patient_id=?2) ORDER BY d.created_at DESC LIMIT 500")?;
        let rows = statement.query_map(params![professional_id, patient_id], document_from_row)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn document_for_export(&self, id: &str, user: &str) -> Result<Document, AppError> {
        let patient: Option<Option<String>> = self
            .connection
            .query_row("SELECT patient_id FROM documents WHERE id=?1", [id], |r| {
                r.get(0)
            })
            .optional()?;
        self.check_document_patient(
            user,
            patient.flatten().as_deref(),
            "document.export_requested",
        )?;
        self.find_document(id)?.ok_or(AppError::NotFound)
    }
    fn find_document(&self, id: &str) -> Result<Option<Document>, AppError> {
        self.connection.query_row(
            "SELECT d.id,d.patient_id,p.full_name,d.title,d.document_type,d.template_version,d.encrypted_path,d.checksum,d.created_at FROM documents d LEFT JOIN patients p ON p.id=d.patient_id WHERE d.id=?1",
            [id],
            document_from_row,
        ).optional().map_err(AppError::from)
    }

    pub fn insert_document(
        &self,
        input: &RegisterDocumentInput,
        actor_id: &str,
    ) -> Result<Document, AppError> {
        self.check_document_patient(actor_id, input.patient_id.as_deref(), "document.generated")?;
        let tx = self.connection.unchecked_transaction()?;
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        self.connection.execute(
            "INSERT INTO documents(id, patient_id, title, document_type, template_version, encrypted_path, checksum, created_by, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
            params![id, input.patient_id, input.title, input.document_type, input.template_version, input.encrypted_path, input.checksum, actor_id, now],
        )?;
        let patient_name = if let Some(patient_id) = input.patient_id.as_deref() {
            Some(self.connection.query_row(
                "SELECT full_name FROM patients WHERE id=?1",
                [patient_id],
                |row| row.get(0),
            )?)
        } else {
            None
        };
        self.insert_audit_event(
            Some(actor_id),
            "document.generated",
            "document",
            Some(&id),
            "success",
            &json!({"type":input.document_type}),
        )?;
        tx.commit()?;
        Ok(Document {
            id,
            patient_id: input.patient_id.clone(),
            patient_name,
            title: input.title.clone(),
            document_type: input.document_type.clone(),
            template_version: input.template_version,
            encrypted_path: input.encrypted_path.clone(),
            checksum: input.checksum.clone(),
            created_at: now,
        })
    }
}

fn document_from_row(row: &Row<'_>) -> rusqlite::Result<Document> {
    Ok(Document {
        id: row.get(0)?,
        patient_id: row.get(1)?,
        patient_name: row.get(2)?,
        title: row.get(3)?,
        document_type: row.get(4)?,
        template_version: row.get(5)?,
        encrypted_path: row.get(6)?,
        checksum: row.get(7)?,
        created_at: row.get(8)?,
    })
}
