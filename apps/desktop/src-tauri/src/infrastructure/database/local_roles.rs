use super::Database;
use crate::{
    application::{
        authorization::{permits, Permission},
        validation,
    },
    domain::models::Role,
    error::AppError,
};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    None,
    Read,
    Write,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Policy {
    pub patients: Level,
    pub schedule: Level,
    pub records: Level,
    pub documents: Level,
    pub finance: Level,
}

impl Policy {
    fn validate(&self, base: &Role) -> Result<(), AppError> {
        use Permission::*;
        let entries = [
            (self.patients, ManagePatients),
            (self.schedule, ManageSchedule),
            (self.documents, ManageDocuments),
            (self.finance, ManageFinance),
            (
                self.records,
                if self.records == Level::Write {
                    WriteClinicalRecords
                } else {
                    ReadClinicalRecords
                },
            ),
        ];
        if matches!(base, Role::Admin | Role::Owner)
            || entries
                .iter()
                .any(|(l, p)| *l != Level::None && !permits(base, *p))
        {
            return Err(AppError::Forbidden);
        }
        if entries.iter().all(|(l, _)| *l == Level::None) {
            return Err(AppError::Validation("Libere pelo menos um módulo.".into()));
        }
        Ok(())
    }
    fn parse(raw: &str, base: &Role) -> Result<Self, AppError> {
        let policy: Self = serde_json::from_str(raw).map_err(|_| AppError::Forbidden)?;
        policy.validate(base)?;
        Ok(policy)
    }
    pub fn allows(&self, module: &str, write: bool) -> bool {
        let level = match module {
            "patients" => self.patients,
            "schedule" => self.schedule,
            "records" => self.records,
            "finance" => self.finance,
            "documents" => self.documents,
            // Only expose the patient picker when a permitted workflow uses it.
            "directory" => {
                return !write
                    && (self.patients != Level::None
                        || self.records != Level::None
                        || self.documents != Level::None
                        || self.schedule == Level::Write
                        || self.finance == Level::Write)
            }
            "dashboard" => return !write,
            _ => return false,
        };
        level == Level::Write || (!write && level == Level::Read)
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct LocalAccess {
    pub name: String,
    pub policy: Policy,
}

#[derive(Clone, Deserialize)]
#[serde(tag = "action", rename_all = "lowercase", deny_unknown_fields)]
pub enum Departure {
    Transfer { id: String, version: i64 },
    Restore,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct LocalRole {
    pub id: Option<String>,
    pub version: i64,
    pub base: Role,
    pub name: String,
    pub policy: Policy,
    pub members: Vec<String>,
    #[serde(skip_serializing)]
    pub departure: Option<Departure>,
}

impl Database {
    pub fn create_managed_user(
        &self,
        actor: &str,
        name: &str,
        username: &str,
        hash: &str,
        input: &crate::domain::models::CreateUserInput,
    ) -> Result<crate::domain::models::UserSummary, AppError> {
        if input.role == Role::Owner {
            return Err(AppError::Forbidden);
        }
        if input.local_role.is_some() {
            self.require_role_owner(actor)?;
        }
        let tx = self.connection.unchecked_transaction()?;
        if !tx.query_row("SELECT EXISTS(SELECT 1 FROM users WHERE id=? AND status='active' AND role IN ('owner','admin'))",[actor],|r|r.get::<_,bool>(0))?{return Err(AppError::Forbidden)}
        let user = self.insert_user(
            name,
            username,
            hash,
            &input.role,
            input.professional_registration.as_deref(),
        )?;
        if let Some(choice) = &input.local_role {
            if tx.execute(
                "UPDATE local_roles SET version=version+1 WHERE id=? AND base=? AND version=?",
                params![choice.id, input.role.as_str(), choice.version],
            )? != 1
            {
                return Err(AppError::Conflict(
                    "O cargo mudou. Feche e reabra o cadastro para revisar o acesso.".into(),
                ));
            }
            tx.execute(
                "INSERT INTO local_role_members(user_id,role_id) VALUES(?,?)",
                params![user.id, choice.id],
            )?;
            self.local_access(&user.id)?.ok_or(AppError::Forbidden)?;
            self.insert_audit_event(
                Some(actor),
                "local_role.assigned",
                "local_role",
                Some(&choice.id),
                "success",
                &json!({"member":user.id,"version":choice.version+1}),
            )?;
        }
        self.insert_audit_event(
            Some(actor),
            "user.created",
            "user",
            Some(&user.id),
            "success",
            &json!({"role":input.role.as_str()}),
        )?;
        tx.commit()?;
        Ok(user)
    }

    pub fn local_access(&self, user: &str) -> Result<Option<LocalAccess>, AppError> {
        let (role, assigned, base, name, raw): (
            String,
            bool,
            Option<String>,
            Option<String>,
            Option<String>,
        ) = self
            .connection
            .query_row(
                "SELECT u.role,m.user_id IS NOT NULL,r.base,r.name,r.policy_json FROM users u
 LEFT JOIN local_role_members m ON m.user_id=u.id LEFT JOIN local_roles r ON r.id=m.role_id
 WHERE u.id=?1 AND u.status='active'",
                [user],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .optional()?
            .ok_or(AppError::InvalidSession)?;
        if !assigned {
            return Ok(None);
        }
        if base.as_ref() != Some(&role) {
            return Err(AppError::Forbidden);
        }
        Ok(Some(LocalAccess {
            name: name.ok_or(AppError::Forbidden)?,
            policy: Policy::parse(
                &raw.ok_or(AppError::Forbidden)?,
                &Role::parse(&role).ok_or(AppError::Forbidden)?,
            )?,
        }))
    }

    pub fn check_local_access(
        &self,
        user: &str,
        module: &str,
        write: bool,
    ) -> Result<(), AppError> {
        if self
            .local_access(user)?
            .is_some_and(|r| !r.policy.allows(module, write))
        {
            return self.deny_resource(
                user,
                if write {
                    "local_role.write"
                } else {
                    "local_role.read"
                },
                module,
            );
        }
        Ok(())
    }
    fn require_role_owner(&self, user: &str) -> Result<(), AppError> {
        if !self.connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM users WHERE id=? AND role='owner' AND status='active')",
            [user],
            |r| r.get::<_, bool>(0),
        )? {
            return self.deny_resource(user, "local_role.manage", "local_role");
        }
        Ok(())
    }
    pub fn list_local_roles(&self, user: &str) -> Result<Vec<LocalRole>, AppError> {
        self.require_role_owner(user)?;
        let mut stmt = self
            .connection
            .prepare("SELECT id,name,base,version,policy_json FROM local_roles ORDER BY name")?;
        let mut members = self
            .connection
            .prepare("SELECT user_id FROM local_role_members WHERE role_id=? ORDER BY user_id")?;
        let mut rows = stmt.query([])?;
        let mut roles = vec![];
        while let Some(row) = rows.next()? {
            let id: String = row.get(0)?;
            let base = Role::parse(&row.get::<_, String>(2)?).ok_or(AppError::Forbidden)?;
            let users = members
                .query_map([&id], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            roles.push(LocalRole {
                id: Some(id),
                name: row.get(1)?,
                version: row.get(3)?,
                policy: Policy::parse(&row.get::<_, String>(4)?, &base)?,
                base,
                members: users,
                departure: None,
            });
        }
        Ok(roles)
    }

    pub fn save_local_role(&self, user: &str, input: LocalRole) -> Result<Vec<String>, AppError> {
        self.require_role_owner(user)?;
        input.policy.validate(&input.base)?;
        let name = validation::required_text(&input.name, "Cargo", 2, 80)?;
        let tx = self.connection.unchecked_transaction()?;
        let conflict =
            || AppError::Conflict("Cargo ou equipe alterados. Recarregue os cargos.".into());
        let roles = self.list_local_roles(user)?;
        let previous = roles.iter().find(|r| r.id == input.id);
        let id = match (&input.id, &previous) {
            (None, None) if input.version == 0 => Uuid::new_v4().to_string(),
            (Some(id), Some(old)) if old.version == input.version && old.base == input.base => {
                id.clone()
            }
            _ => return Err(conflict()),
        };
        if tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM local_roles WHERE name=? AND id<>?)",
            params![name, id],
            |r| r.get::<_, bool>(0),
        )? {
            return Err(AppError::Conflict(
                "Já existe um cargo com esse nome.".into(),
            ));
        }
        let version = input.version + 1;
        tx.execute("INSERT INTO local_roles(id,name,base,version,policy_json) VALUES(?,?,?,?,?)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name,version=excluded.version,policy_json=excluded.policy_json",
 params![id,name,input.base.as_str(),version,json!(input.policy).to_string()])?;
        let retained: std::collections::HashSet<_> = input.members.iter().collect();
        let removed: Vec<_> = previous
            .into_iter()
            .flat_map(|old| old.members.iter())
            .filter(|member| !retained.contains(member))
            .collect();
        match (&input.departure, removed.is_empty()) {
            (None, true) => {}
            (Some(Departure::Restore), false) => {
                self.insert_audit_event(
                    Some(user),
                    "local_role.restored",
                    "local_role",
                    Some(&id),
                    "success",
                    &json!({"members":removed,"version":version,"base":input.base}),
                )?;
            }
            (
                Some(Departure::Transfer {
                    id: target,
                    version: expected,
                }),
                false,
            ) => {
                let destination = roles
                    .iter()
                    .find(|role| {
                        role.id.as_ref() == Some(target)
                            && role.base == input.base
                            && role.version == *expected
                            && target != &id
                    })
                    .ok_or_else(conflict)?;
                if tx.execute(
                    "UPDATE local_roles SET version=version+1 WHERE id=? AND version=?",
                    params![target, expected],
                )? != 1
                {
                    return Err(conflict());
                }
                for member in &removed {
                    if tx.execute("UPDATE local_role_members SET role_id=? WHERE user_id=? AND role_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND role=?)",params![target,member,id,member,input.base.as_str()])?!=1{return Err(conflict())}
                }
                self.insert_audit_event(Some(user),"local_role.transferred","local_role",Some(target),"success",&json!({"source":id,"sourceVersion":version,"members":removed,"version":destination.version+1,"policy":destination.policy}))?;
            }
            _ => {
                return Err(AppError::Validation(
                    "Escolha o destino das contas removidas e confirme a mudança.".into(),
                ))
            }
        }
        tx.execute("DELETE FROM local_role_members WHERE role_id=?", [&id])?;
        for member in &input.members {
            if tx.execute("INSERT OR IGNORE INTO local_role_members(user_id,role_id) SELECT id,? FROM users WHERE id=? AND role=?",params![id,member,input.base.as_str()])?!=1{return Err(conflict())}
        }
        if tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_config')",
            [],
            |r| r.get::<_, bool>(0),
        )? {
            tx.execute("UPDATE sync_config SET enabled=0,recipient_scope=NULL WHERE recipient_scope IS NOT NULL AND recipient_user_id IN(SELECT user_id FROM local_role_members WHERE role_id=?)",[&id])?;
        }
        self.insert_audit_event(Some(user),"local_role.saved","local_role",Some(&id),"success",
 &json!({"base":input.base,"version":version,"before":previous.as_ref().map(|r|json!({"policy":r.policy,"members":r.members})),"policy":input.policy,"members":input.members}))?;
        tx.commit()?;
        let mut affected = input.members;
        if let Some(old) = previous {
            affected.extend(old.members.iter().cloned())
        }
        affected.sort();
        affected.dedup();
        Ok(affected)
    }
}
