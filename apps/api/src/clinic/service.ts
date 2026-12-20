import {
  nextResearch,
  type ResearchSnapshot,
  type ResearchEvent,
  type researchQuery,
  type reviewQuery,
  type reviewItem,
} from './research.js';
import { inspectBundle } from './rnds.js';
import { consultationXML, type tissInput } from './tiss.js';
import { Operations } from './operations.js';
import { PatientPortal } from './patient.js';
import { verifyCMS, type signInput } from './signature.js';
import { goalState } from './care-goals.js';
import { examState } from './exam.js';
import { referralState } from './referral.js';
import { ClinicMfa } from './mfa.js';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  catalog,
  reportModels,
  encounterIssue,
  encounterText,
  psychologicalReport,
  medicalReportTitle,
  diagnosisGrant,
} from '../../clinic-web/care.js';
import { measurementDelta } from '../../clinic-web/observations.js';
import { summaryChanges } from '../../clinic-web/summary.js';
import type { z } from 'zod';
import { AppError, errors } from '../domain/errors.js';
import { PostgresDatabase } from '../repositories/postgres/database.js';
import { ClinicCipher, digest, hashPassword, token, verifyPassword } from './crypto.js';
import {
  type attendanceQuery,
  type auditQuery,
  summaryEntry,
  type summaryInput,
  type summaryQuery,
  type consentInput,
  observationInput,
  type observationPair,
  type followUpInput,
  type followUpQuery,
  type encounterInput,
  type groupSessionInput,
  type groupAmendInput,
  type restrictedInput,
  type ReportInput,
  schemas,
  teamModules,
  type Module,
  type Permissions,
  type RoleInput,
  permissionsSchema,
  type roleChange,
  type CareProfile,
} from './schema.js';

type Access = 'none' | 'read' | 'write';
export type Actor = {
  clinicId: string;
  clinicName: string;
  mfaEnabled: boolean;
  discipline: string | null;
  registration: string | null;
  specialty: string | null;
  id: string;
  name: string;
  roleId: string | null;
  roleName: string | null;
  permissions: Permissions | null;
  linkedPatientsOnly: boolean;
};
type Entry = {
  id: string;
  version: number;
  module: Module;
  ciphertext: Buffer;
  patient_id: string | null;
  professional_id: string | null;
  created_at: Date;
};
type Login = { clinicId: string; username: string; password: string };

const entryColumns = 'id, version, module, ciphertext, patient_id, professional_id, created_at';
const writePermissions = permissionsSchema.parse(
  Object.fromEntries(
    teamModules.map((key) => [key, ['team', 'reports'].includes(key) ? 'read' : 'write']),
  ),
);
const permissionKey = (module: Module) => (module === 'payments' ? 'billing' : module);
const scoped = (actor: Actor, module: Module) =>
  module === 'records' || (actor.roleId !== null && actor.linkedPatientsOnly);
export const prefix = (clinic: string, id: string, module: Module) => `${clinic}/${module}/${id}`;
const can = (actor: Actor, module: keyof Permissions, access: Exclude<Access, 'none'>) => {
  const granted = (actor.permissions ?? writePermissions)[module];
  return granted === 'write' || (granted === 'read' && access === 'read');
};
function requireAccess(actor: Actor, module: keyof Permissions, access: Exclude<Access, 'none'>) {
  if (!can(actor, module, access)) throw errors.forbidden();
}
export function requireOwner(actor: Actor) {
  if (actor.roleId !== null) throw errors.forbidden();
}
export async function serialize(db: PoolClient, clinicId: string, write: boolean) {
  await db.query(
    `SELECT pg_advisory_xact_lock${write ? '' : '_shared'}(hashtextextended($1::text, 937013))`,
    [clinicId],
  );
}
export async function audit(
  db: PoolClient,
  actor: Pick<Actor, 'id' | 'clinicId'>,
  action: string,
  resource: string,
  id?: string,
  patientKeys?: string[],
  accessChange?: z.infer<typeof roleChange>,
) {
  await db.query(
    `INSERT INTO audit_events (clinic_id, action, resource_type, resource_id, result, metadata)
     VALUES ($1, $2, $3, $4, 'success', jsonb_strip_nulls(jsonb_build_object('staffId', $5::text,'patientKeys',$6::text[])) || $7::jsonb)`,
    [
      actor.clinicId,
      action,
      resource,
      id ?? null,
      actor.id,
      patientKeys ?? null,
      accessChange ? { accessChange } : {},
    ],
  );
}
async function lookup(db: PoolClient, clinicId: string, module: Module, id: string) {
  const { rows } = await db.query<Entry>(
    `SELECT ${entryColumns} FROM clinic_entries WHERE clinic_id=$1 AND module=$2 AND id=$3`,
    [clinicId, module, id],
  );
  if (!rows[0]) throw errors.notFound();
  return rows[0];
}
async function checkLink(db: PoolClient, actor: Actor, module: Module, patientId: string | null) {
  if (!scoped(actor, module)) return;
  const { rowCount } = await db.query(
    'SELECT 1 FROM clinic_patient_links WHERE clinic_id=$1 AND patient_id=$2 AND staff_id=$3',
    [actor.clinicId, patientId, actor.id],
  );
  if (!rowCount) throw errors.forbidden();
}

type FollowUpRow = {
  id: string;
  patient_id: string;
  task_id: string;
  assignee_id: string;
  due: string;
  state: string;
  created_at: Date;
  ciphertext: Buffer;
};
const followUpTeamSql = `SELECT s.id,s.name,s.discipline,s.registration FROM clinic_patient_links l
 JOIN clinic_staff s ON (s.clinic_id,s.id)=(l.clinic_id,l.staff_id)
 LEFT JOIN clinic_roles r ON (r.clinic_id,r.id)=(s.clinic_id,s.role_id)
 WHERE l.clinic_id=$1 AND l.patient_id=$2 AND s.active AND s.password_hash IS NOT NULL
 AND (s.role_id IS NULL OR (r.permissions->>'records'='write' AND r.permissions->>'patients' IN ('read','write')))`;
const followContext = (clinic: string, patient: string, id: string) =>
  [clinic, 'follow-up', patient, id].join('/');
export class ClinicService {
  private readonly cipher: ClinicCipher;
  readonly operations: Operations;
  readonly portal: PatientPortal;
  readonly mfa: ClinicMfa;

  constructor(
    private readonly database: PostgresDatabase,
    key: string,
    private readonly videoOrigin?: string,
    private readonly pins: Record<string, string> = {},
  ) {
    this.cipher = new ClinicCipher(key);
    this.operations = new Operations(this.cipher);
    this.portal = new PatientPortal(database, this.cipher, this.operations);
    this.mfa = new ClinicMfa(this.cipher, audit);
  }

  async login(input: Login & { factor?: string | undefined }) {
    const { rows } = await this.database.query<{ id: string; password_hash: string }>(
      `SELECT s.id, s.password_hash FROM clinic_staff s JOIN clinics c ON c.id=s.clinic_id
       WHERE s.clinic_id=$1 AND s.username=$2 AND s.active AND c.status='active'`,
      [input.clinicId, input.username],
    );
    const person = rows[0];
    if (!(await verifyPassword(input.password, person?.password_hash)) || !person) {
      await this.database.query(
        `INSERT INTO audit_events(clinic_id,action,resource_type,result,metadata)
         SELECT id,'clinic.login.denied','session','denied',jsonb_strip_nulls(jsonb_build_object('staffId',$2::text))
         FROM clinics WHERE id=$1 AND status='active'`,
        [input.clinicId, person?.id ?? null],
      );
      throw errors.unauthenticated();
    }
    const result = await this.database.transaction(async (db) => {
      await serialize(db, input.clinicId, true);
      const { rowCount } = await db.query(
        `SELECT 1 FROM clinic_staff s JOIN clinics c ON c.id=s.clinic_id
         WHERE s.clinic_id=$1 AND s.id=$2 AND s.active AND c.status='active' AND s.password_hash=$3`,
        [input.clinicId, person.id, person.password_hash],
      );
      if (!rowCount) throw errors.unauthenticated();
      if (!(await this.mfa.login(db, { clinicId: input.clinicId, id: person.id }, input.factor)))
        return null;
      const session = token();
      await db.query(
        `DELETE FROM clinic_sessions WHERE clinic_id=$1 AND staff_id=$2 AND (expires_at<=clock_timestamp() OR last_activity_at<=clock_timestamp()-interval '15 minutes')`,
        [input.clinicId, person.id],
      );
      await db.query(
        "INSERT INTO clinic_sessions(token_hash,clinic_id,staff_id,expires_at) VALUES ($1,$2,$3,clock_timestamp() + interval '8 hours')",
        [digest(session), input.clinicId, person.id],
      );
      await audit(db, { clinicId: input.clinicId, id: person.id }, 'clinic.login', 'session');
      return session;
    });
    if (!result) throw errors.unauthenticated();
    return result;
  }

  async activate(input: Login & { code: string }) {
    const code = digest(input.code);
    const { rowCount } = await this.database.query(
      `SELECT 1 FROM clinic_staff s JOIN clinics c ON c.id=s.clinic_id
       WHERE s.clinic_id=$1 AND s.username=$2 AND s.activation_hash=$3
       AND s.active AND c.status='active' AND s.activation_expires_at>now()`,
      [input.clinicId, input.username, code],
    );
    if (!rowCount) throw errors.unauthenticated();
    const passwordHash = await hashPassword(input.password);
    await this.database.transaction(async (db) => {
      await serialize(db, input.clinicId, true);
      const { rowCount, rows } = await db.query<{ id: string }>(
        `UPDATE clinic_staff s SET password_hash=$4, activation_hash=NULL, activation_expires_at=NULL
         FROM clinics c WHERE c.id=s.clinic_id AND c.status='active' AND s.active
         AND s.clinic_id=$1 AND s.username=$2 AND s.activation_hash=$3 AND s.activation_expires_at>now() RETURNING s.id`,
        [input.clinicId, input.username, code, passwordHash],
      );
      if (!rowCount) throw errors.unauthenticated();
      await audit(
        db,
        { clinicId: input.clinicId, id: rows[0]!.id },
        'clinic.activated',
        'staff',
        rows[0]!.id,
      );
    });
  }

  async withSession<T>(
    session: string,
    write: boolean,
    work: (db: PoolClient, actor: Actor) => Promise<T>,
    operation = 'session',
    expectedActor?: string,
    patientTarget?: string,
  ) {
    if (!/^[a-f0-9]{48}$/.test(session)) throw errors.unauthenticated();
    let verified: Actor | undefined;
    try {
      const result = await this.database.transaction(async (db) => {
        const hash = digest(session);
        const location = await db.query<{ clinic_id: string }>(
          'SELECT clinic_id FROM clinic_sessions WHERE token_hash=$1',
          [hash],
        );
        const clinicId = location.rows[0]?.clinic_id;
        if (!clinicId) throw errors.unauthenticated();
        await serialize(db, clinicId, write);
        const { rows } = await db.query<Actor & { idleMs: number; absoluteMs: number }>(
          `SELECT c.id AS "clinicId", c.name AS "clinicName", s.id, s.name, s.discipline, s.registration, s.specialty, (s.mfa_active IS NOT NULL) AS "mfaEnabled",
         r.id AS "roleId", r.name AS "roleName", r.permissions,
         coalesce(r.linked_patients_only, false) AS "linkedPatientsOnly",
         floor(extract(epoch from (t.last_activity_at + interval '15 minutes' - clock_timestamp()))*1000)::int AS "idleMs",
         floor(extract(epoch from (t.expires_at - clock_timestamp()))*1000)::int AS "absoluteMs"
         FROM clinic_sessions t JOIN clinic_staff s ON (s.clinic_id,s.id)=(t.clinic_id,t.staff_id)
         JOIN clinics c ON c.id=s.clinic_id
         LEFT JOIN clinic_roles r ON (r.clinic_id,r.id)=(s.clinic_id,s.role_id)
         WHERE c.id=$1 AND t.token_hash=$2 AND s.active AND c.status='active'`,
          [clinicId, hash],
        );
        if (!rows[0]) throw errors.unauthenticated();
        if (rows[0].idleMs <= 0 || rows[0].absoluteMs <= 0) {
          const removed = await db.query('DELETE FROM clinic_sessions WHERE token_hash=$1', [hash]);
          if (removed.rowCount) await audit(db, rows[0], 'clinic.session.expired', 'session');
          return null;
        }
        verified = rows[0];
        if (expectedActor && expectedActor !== verified.id) throw errors.unauthenticated();
        if (verified.permissions?.mfaPolicy === 'required') {
          if (operation === 'POST /clinic/api/mfa/disable') throw errors.forbidden();
          if (
            !verified.mfaEnabled &&
            ![
              'GET /clinic/api/me',
              'POST /clinic/api/mfa/start',
              'POST /clinic/api/mfa/confirm',
              'POST /clinic/api/session/activity',
              'session',
            ].includes(operation)
          )
            throw errors.forbidden();
        }
        return { value: await work(db, rows[0]) };
      });
      // Commit expiration and its audit before returning 401.
      if (!result) throw errors.unauthenticated();
      return result.value;
    } catch (error) {
      // Persist the denial only after rollback and release of the original connection.
      if (verified) {
        const status = error instanceof AppError ? error.statusCode : 500;
        await this.database.query(
          `INSERT INTO audit_events(clinic_id,action,resource_type,result,metadata)
           VALUES ($1,'clinic.request.rejected',$2,$3,jsonb_strip_nulls(jsonb_build_object('staffId',$4::text,'patientKeys',$5::text[])))`,
          [
            verified.clinicId,
            operation,
            status === 403 ? 'denied' : 'failure',
            verified.id,
            patientTarget ? [this.cipher.auditPatient(verified.clinicId, patientTarget)] : null,
          ],
        );
      }
      throw error;
    }
  }

  async activity(db: PoolClient, session: string) {
    const updated = await db.query(
      `UPDATE clinic_sessions SET last_activity_at=clock_timestamp()
      WHERE token_hash=$1 AND expires_at>clock_timestamp() AND last_activity_at>clock_timestamp()-interval '15 minutes'`,
      [digest(session)],
    );
    if (!updated.rowCount) throw errors.unauthenticated();
  }

  me(actor: Actor) {
    return {
      ...actor,
      permissions: actor.permissions ?? writePermissions,
      owner: actor.roleId === null,
      videoOrigin: this.videoOrigin,
    };
  }

  async logout(session: string) {
    await this.withSession(session, true, async (db, actor) => {
      await audit(db, actor, 'clinic.logout', 'session');
      await db.query('DELETE FROM clinic_sessions WHERE token_hash=$1', [digest(session)]);
    });
  }

  async revokeSessions(db: PoolClient, actor: Actor, staffId: string) {
    requireOwner(actor);
    const person = await db.query('SELECT 1 FROM clinic_staff WHERE clinic_id=$1 AND id=$2', [
      actor.clinicId,
      staffId,
    ]);
    if (!person.rowCount) throw errors.notFound();
    const removed = await db.query(
      'DELETE FROM clinic_sessions WHERE clinic_id=$1 AND staff_id=$2',
      [actor.clinicId, staffId],
    );
    await audit(db, actor, 'clinic.sessions.revoked', 'staff', staffId);
    return { revoked: removed.rowCount };
  }

  async listTeam(db: PoolClient, actor: Actor) {
    requireAccess(actor, 'team', 'read');
    const roles = await db.query(
      `SELECT id, name, permissions, linked_patients_only AS "linkedPatientsOnly", version
       FROM clinic_roles WHERE clinic_id=$1 ORDER BY name`,
      [actor.clinicId],
    );
    const staff = await db.query(
      `SELECT id, name, username, discipline, registration, specialty, role_id AS "roleId", active, (password_hash IS NULL) AS pending
       FROM clinic_staff WHERE clinic_id=$1 ORDER BY name`,
      [actor.clinicId],
    );
    await audit(db, actor, 'clinic.team.listed', 'team');
    return { roles: roles.rows, staff: staff.rows };
  }

  private async roleMembers(db: PoolClient, clinicId: string, id: string) {
    const { rows: staff } = await db.query<{
      id: string;
      name: string;
      username: string;
      active: boolean;
      pending: boolean;
    }>(
      `SELECT id,name,username,active,(password_hash IS NULL) AS pending FROM clinic_staff
       WHERE clinic_id=$1 AND role_id=$2 ORDER BY id`,
      [clinicId, id],
    );
    const accounts = { active: 0, pending: 0, inactive: 0 };
    for (const member of staff)
      accounts[!member.active ? 'inactive' : member.pending ? 'pending' : 'active']++;
    return { staff, accounts, membership: digest(JSON.stringify([clinicId, id, staff])) };
  }

  async roleImpact(db: PoolClient, actor: Actor, id: string) {
    requireOwner(actor);
    const { rows } = await db.query(
      'SELECT version FROM clinic_roles WHERE clinic_id=$1 AND id=$2',
      [actor.clinicId, id],
    );
    if (!rows[0]) throw errors.notFound();
    const members = await this.roleMembers(db, actor.clinicId, id);
    await audit(db, actor, 'clinic.role.impact', 'role', id);
    return { version: rows[0].version, ...members };
  }

  async roleHistory(db: PoolClient, actor: Actor, id: string, before?: string) {
    requireOwner(actor);
    const { rowCount } = await db.query('SELECT 1 FROM clinic_roles WHERE clinic_id=$1 AND id=$2', [
      actor.clinicId,
      id,
    ]);
    if (!rowCount) throw errors.notFound();
    const { rows } = await db.query(
      `SELECT a.id::text AS id,a.created_at AS "createdAt",a.metadata->>'staffId' AS "staffId",
         s.name AS "staffName",a.metadata->'accessChange' AS change
       FROM audit_events a LEFT JOIN clinic_staff s ON s.clinic_id=a.clinic_id AND s.id::text=a.metadata->>'staffId'
       WHERE a.clinic_id=$1 AND a.resource_id=$2 AND a.resource_type='role'
         AND a.action='clinic.role.saved' AND a.result='success' AND ($3::bigint IS NULL OR a.id<$3)
       ORDER BY a.id DESC LIMIT 51`,
      [actor.clinicId, id, before ?? null],
    );
    await audit(db, actor, 'clinic.role.history', 'role', id);
    return { items: rows.slice(0, 50), next: rows.length > 50 ? rows[49].id : null };
  }

  async saveRole(
    db: PoolClient,
    actor: Actor,
    input: RoleInput,
    id: string = randomUUID(),
    version?: number,
    expectedMembership?: string,
  ) {
    requireOwner(actor);
    const { accounts, membership } = await this.roleMembers(db, actor.clinicId, id);
    if (expectedMembership && expectedMembership !== membership)
      throw errors.conflict(
        'As contas do cargo mudaram. Atualize a equipe e confira o impacto novamente.',
      );
    let previous: z.infer<typeof roleChange>['previous'] = null;
    let renamed = false;
    if (version !== undefined) {
      const { rows } = await db.query<RoleInput>(
        'SELECT name,permissions,linked_patients_only AS "linkedPatientsOnly" FROM clinic_roles WHERE clinic_id=$1 AND id=$2 AND version=$3 FOR UPDATE',
        [actor.clinicId, id, version],
      );
      const prior = rows[0];
      if (!prior) throw errors.conflict('O cargo mudou. Atualize a lista antes de salvar.');
      previous = {
        permissions: permissionsSchema.parse(prior.permissions),
        linkedPatientsOnly: prior.linkedPatientsOnly,
      };
      renamed = prior.name !== input.name;
    }
    const params = [actor.clinicId, id, input.name, input.permissions, input.linkedPatientsOnly];
    try {
      if (version === undefined) {
        await db.query(
          'INSERT INTO clinic_roles (clinic_id,id,name,permissions,linked_patients_only) VALUES ($1,$2,$3,$4,$5)',
          params,
        );
      } else {
        const { rowCount } = await db.query(
          `UPDATE clinic_roles SET name=$3, permissions=$4, linked_patients_only=$5, version=version+1
           WHERE clinic_id=$1 AND id=$2 AND version=$6`,
          [...params, version],
        );
        if (!rowCount) throw errors.conflict('O cargo mudou. Atualize a lista antes de salvar.');
      }
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw errors.conflict('Já existe um cargo com esse nome.');
      throw error;
    }
    await audit(db, actor, 'clinic.role.saved', 'role', id, undefined, {
      version: (version ?? 0) + 1,
      previous,
      renamed,
      accounts,
      current: { permissions: input.permissions, linkedPatientsOnly: input.linkedPatientsOnly },
    });
    return { id };
  }

  async invite(
    db: PoolClient,
    actor: Actor,
    input: { name: string; username: string; roleId: string },
  ) {
    requireOwner(actor);
    const code = token();
    const staffId = randomUUID();
    try {
      const { rowCount } = await db.query(
        `INSERT INTO clinic_staff (clinic_id,id,username,name,role_id,activation_hash,activation_expires_at)
         SELECT clinic_id,$2,$3,$4,id,$6,now()+interval '24 hours' FROM clinic_roles WHERE clinic_id=$1 AND id=$5`,
        [actor.clinicId, staffId, input.username, input.name, input.roleId, digest(code)],
      );
      if (!rowCount) throw errors.notFound();
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw errors.conflict('Esse usuário já existe na clínica.');
      throw error;
    }
    await audit(db, actor, 'clinic.staff.invited', 'staff', staffId);
    return { id: staffId, code };
  }

  async setStaff(db: PoolClient, actor: Actor, staffId: string, roleId: string, active: boolean) {
    requireOwner(actor);
    const { rowCount } = await db.query(
      `UPDATE clinic_staff s SET role_id=r.id, active=$4 FROM clinic_roles r
       WHERE s.clinic_id=$1 AND s.id=$2 AND s.role_id IS NOT NULL AND r.clinic_id=$1 AND r.id=$3`,
      [actor.clinicId, staffId, roleId, active],
    );
    if (!rowCount) throw errors.notFound();
    if (!active)
      await db.query('DELETE FROM clinic_sessions WHERE clinic_id=$1 AND staff_id=$2', [
        actor.clinicId,
        staffId,
      ]);
    await audit(db, actor, 'clinic.staff.updated', 'staff', staffId);
  }

  async setProfile(db: PoolClient, actor: Actor, staffId: string, profile: CareProfile) {
    requireOwner(actor);
    const result = await db.query(
      'UPDATE clinic_staff SET discipline=$3,registration=$4,specialty=$5 WHERE clinic_id=$1 AND id=$2',
      [
        actor.clinicId,
        staffId,
        profile.discipline,
        profile.registration,
        profile.specialty || null,
      ],
    );
    if (!result.rowCount) throw errors.notFound();
    await audit(db, actor, 'clinic.staff.profile', 'staff', staffId);
    return { ok: true };
  }

  async resetStaff(db: PoolClient, actor: Actor, staffId: string) {
    requireOwner(actor);
    const code = token();
    const { rowCount } = await db.query(
      `UPDATE clinic_staff SET password_hash=NULL,mfa_pending=NULL,activation_hash=$3,activation_expires_at=now()+interval '24 hours'
       WHERE clinic_id=$1 AND id=$2 AND role_id IS NOT NULL AND active`,
      [actor.clinicId, staffId, digest(code)],
    );
    if (!rowCount) throw errors.notFound();
    await db.query('DELETE FROM clinic_sessions WHERE clinic_id=$1 AND staff_id=$2', [
      actor.clinicId,
      staffId,
    ]);
    await audit(db, actor, 'clinic.staff.reset', 'staff', staffId);
    return { code };
  }

  async professionals(db: PoolClient, actor: Actor) {
    if (!(['schedule', 'patients'] as const).some((module) => can(actor, module, 'read')))
      throw errors.forbidden();
    const { rows } = await db.query(
      `SELECT s.id,s.name,s.discipline,s.registration FROM clinic_staff s LEFT JOIN clinic_roles r ON (s.clinic_id,s.role_id)=(r.clinic_id,r.id)
       WHERE s.clinic_id=$1 AND s.active AND (s.role_id IS NULL OR r.permissions->>'records' IN ('read','write'))
       ORDER BY s.name`,
      [actor.clinicId],
    );
    await audit(db, actor, 'clinic.professionals.listed', 'staff');
    return rows;
  }

  async patientLinks(db: PoolClient, actor: Actor, patientId: string, links?: string[]) {
    requireOwner(actor);
    await lookup(db, actor.clinicId, 'patients', patientId);
    if (links) {
      const valid = await db.query(
        `SELECT 1 FROM clinic_staff s LEFT JOIN clinic_roles r ON (s.clinic_id,s.role_id)=(r.clinic_id,r.id)
         WHERE s.clinic_id=$1 AND s.id=ANY($2::uuid[]) AND s.active
         AND (s.role_id IS NULL OR r.permissions->>'records' IN ('read','write'))`,
        [actor.clinicId, links],
      );
      if (valid.rowCount !== links.length)
        throw errors.badRequest('Selecione profissionais ativos da clínica.');
      await db.query('DELETE FROM clinic_patient_links WHERE clinic_id=$1 AND patient_id=$2', [
        actor.clinicId,
        patientId,
      ]);
      await db.query('INSERT INTO clinic_patient_links SELECT $1,$2,unnest($3::uuid[])', [
        actor.clinicId,
        patientId,
        links,
      ]);
      await audit(db, actor, 'clinic.patient.links_updated', 'patients', patientId);
    }
    const { rows } = await db.query<{ staff_id: string }>(
      'SELECT staff_id FROM clinic_patient_links WHERE clinic_id=$1 AND patient_id=$2',
      [actor.clinicId, patientId],
    );
    if (!links) await audit(db, actor, 'clinic.patient.links_listed', 'patients', patientId);
    return rows.map((row) => row.staff_id);
  }

  private decrypt(clinicId: string, entry: Entry) {
    return this.cipher.open(prefix(clinicId, entry.id, entry.module), entry.ciphertext);
  }

  private auditPatients(
    db: PoolClient,
    actor: Actor,
    action: string,
    resource: string,
    id: string | undefined,
    patients: (string | null | undefined)[],
  ) {
    const ids = new Set(patients.filter((value): value is string => !!value));
    return audit(
      db,
      actor,
      action,
      resource,
      id,
      [...ids].map((patient) => this.cipher.auditPatient(actor.clinicId, patient)),
    );
  }

  async list(db: PoolClient, actor: Actor, module: Module, patientId?: string, before?: string) {
    requireAccess(actor, permissionKey(module), 'read');
    const { rows } = await db.query<Entry>(
      `SELECT ${entryColumns} FROM clinic_entries e WHERE clinic_id=$1 AND module=$2
       AND ($3::uuid IS NULL OR coalesce(e.patient_id,e.id)=$3)
       AND (NOT $4::boolean OR EXISTS (SELECT 1 FROM clinic_patient_links l
         WHERE l.clinic_id=e.clinic_id AND l.patient_id=coalesce(e.patient_id,e.id) AND l.staff_id=$5))
       AND (NOT $6::boolean OR e.professional_id=$5)
       AND ($7::uuid IS NULL OR (created_at,id)<(SELECT c.created_at,c.id FROM clinic_entries c
         WHERE c.clinic_id=$1 AND c.module=$2 AND c.id=$7
         AND ($3::uuid IS NULL OR coalesce(c.patient_id,c.id)=$3)
         AND (NOT $4::boolean OR EXISTS(SELECT 1 FROM clinic_patient_links a
           WHERE a.clinic_id=c.clinic_id AND a.patient_id=coalesce(c.patient_id,c.id) AND a.staff_id=$5))
         AND (NOT $6::boolean OR c.professional_id=$5)))
       ORDER BY created_at DESC,id DESC LIMIT 101`,
      [
        actor.clinicId,
        module,
        patientId ?? null,
        scoped(actor, module),
        actor.id,
        module === 'schedule' && scoped(actor, module),
        before ?? null,
      ],
    );
    await this.auditPatients(
      db,
      actor,
      'clinic.entry.listed',
      module,
      patientId,
      rows.slice(0, 100).map((row) => (module === 'patients' ? row.id : row.patient_id)),
    );
    const items = await Promise.all(
      rows.slice(0, 100).map(async (entry) => {
        const data = this.decrypt(actor.clinicId, entry);
        const paid =
          module === 'billing' ? await this.paidAmount(db, actor.clinicId, entry) : undefined;
        return {
          id: entry.id,
          version: entry.version,
          createdAt: entry.created_at,
          professionalId: entry.professional_id,
          data,
          paid,
        };
      }),
    );
    return { items, next: rows.length > 100 ? items.at(-1)?.id : undefined };
  }

  async save(
    db: PoolClient,
    actor: Actor,
    module: Module,
    raw: unknown,
    {
      entryId,
      version,
      requestId,
      encounter,
    }: {
      entryId?: string;
      version?: number;
      requestId?: string;
      encounter?: Omit<z.infer<typeof encounterInput>, 'requestId' | 'appointmentId'>;
    } = {},
  ) {
    requireAccess(actor, permissionKey(module), 'write');
    if (entryId && (module === 'records' || module === 'payments')) throw errors.forbidden();
    const clinicId = actor.clinicId;
    const id = entryId ?? requestId ?? randomUUID();
    const previous = entryId ? await lookup(db, clinicId, module, entryId) : null;
    if (previous) {
      await checkLink(
        db,
        actor,
        module,
        previous.patient_id ?? (module === 'patients' ? id : null),
      );
      if (module === 'schedule' && scoped(actor, module) && previous.professional_id !== actor.id)
        throw errors.forbidden();
      if (previous.version !== version)
        throw errors.conflict('Este registro mudou. Atualize antes de salvar.');
    }

    const data = schemas[module].parse(raw) as Record<string, unknown>;
    if (module === 'patients' && data.reminderChannel === 'whatsapp') {
      if (typeof data.phone !== 'string' || !/^\+[1-9]\d{7,14}$/.test(data.phone))
        throw errors.badRequest('Para lembretes, informe o número com +, país e DDD, sem espaços.');
      if (previous) {
        const old = this.decrypt(clinicId, previous);
        if (old.reminderChannel === 'whatsapp' && old.phone !== data.phone)
          throw errors.badRequest(
            'Desative os lembretes e salve o novo número antes de registrar outra autorização.',
          );
      }
    }
    if (module === 'records') {
      if (encounter) data.encounter = encounter;
      data.author = [actor.name, actor.discipline, actor.registration, actor.specialty]
        .filter(Boolean)
        .join(' · ');
    }
    if (requestId) {
      const { rows } = await db.query<Entry & { created_by: string | null }>(
        `SELECT ${entryColumns},created_by FROM clinic_entries WHERE clinic_id=$1 AND id=$2`,
        [clinicId, requestId],
      );
      const created = rows[0];
      if (created) {
        if (created.module !== module || created.created_by !== actor.id)
          throw errors.conflict('Identificador da operação já utilizado.');
        await checkLink(
          db,
          actor,
          module,
          created.patient_id ?? (module === 'patients' ? id : null),
        );
        if (JSON.stringify(this.decrypt(clinicId, created)) !== JSON.stringify(data)) {
          throw errors.conflict('Este registro já foi salvo. Atualize a lista antes de alterar.');
        }
        await this.auditPatients(db, actor, 'clinic.entry.replayed', module, id, [
          module === 'patients' ? id : created.patient_id,
        ]);
        return { id, version: created.version };
      }
    }
    let patientId = typeof data.patientId === 'string' ? data.patientId : null;
    let professionalId: string | null = null;
    let startsAt: string | null = null;
    let endsAt: string | null = null;
    let occupiesSlot = false;
    if (module !== 'patients' && module !== 'payments')
      await checkLink(db, actor, module, patientId);
    if (patientId) await lookup(db, clinicId, 'patients', patientId);
    if (module === 'payments') {
      const charge = await lookup(db, clinicId, 'billing', data.chargeId as string);
      patientId = charge.patient_id;
      await checkLink(db, actor, module, patientId);
      const chargeData = this.decrypt(clinicId, charge);
      if (chargeData.status === 'cancelled') throw errors.conflict('A cobrança está cancelada.');
      const received = await this.paidAmount(db, clinicId, charge);
      if (received + Number(data.amount) > Number(chargeData.amount))
        throw errors.conflict('O recebimento supera o saldo da cobrança.');
    }
    if (module === 'billing' && previous) {
      const paid = await this.paidAmount(db, clinicId, previous);
      if (
        paid &&
        (previous.patient_id !== patientId ||
          Number(data.amount) < paid ||
          data.status === 'cancelled')
      ) {
        throw errors.conflict('A alteração é incompatível com os recebimentos registrados.');
      }
    }
    if (module === 'schedule') {
      professionalId = data.professionalId as string;
      if (scoped(actor, module) && professionalId !== actor.id) throw errors.forbidden();
      const { rowCount } = await db.query(
        `SELECT 1 FROM clinic_staff s LEFT JOIN clinic_roles r ON (s.clinic_id,s.role_id)=(r.clinic_id,r.id)
         WHERE s.clinic_id=$1 AND s.id=$2 AND s.active
         AND (s.role_id IS NULL OR r.permissions->>'records' IN ('read','write'))`,
        [clinicId, professionalId],
      );
      if (!rowCount) throw errors.badRequest('Selecione um profissional ativo da clínica.');
      startsAt = data.startsAt as string;
      endsAt = data.endsAt as string;
      occupiesSlot = !['cancelled', 'no_show'].includes(data.status as string);
      if (occupiesSlot) {
        const collision = await db.query(
          `SELECT 1 FROM clinic_entries WHERE clinic_id=$1 AND professional_id=$2 AND id<>$3
           AND occupies_slot AND starts_at<$5 AND ends_at>$4 LIMIT 1`,
          [clinicId, professionalId, id, startsAt, endsAt],
        );
        if (collision.rowCount)
          throw errors.conflict('O profissional já tem um atendimento nesse horário.');
      }
    }
    if (module === 'records') {
      professionalId = actor.id;
      if (data.amendmentOf) {
        const original = await lookup(db, clinicId, 'records', data.amendmentOf as string);
        if (original.patient_id !== patientId) throw errors.notFound();
      }
      if (data.appointmentId) {
        const appointment = await lookup(db, clinicId, 'schedule', data.appointmentId as string);
        if (appointment.patient_id !== patientId || appointment.professional_id !== actor.id)
          throw errors.notFound();
      }
    }
    const values = [
      clinicId,
      id,
      module,
      patientId,
      professionalId,
      startsAt,
      endsAt,
      occupiesSlot,
      this.cipher.seal(prefix(clinicId, id, module), data),
      module === 'payments' ? data.chargeId : null,
    ];
    if (previous) {
      await db.query(
        `UPDATE clinic_entries SET patient_id=$4,professional_id=$5,starts_at=$6,ends_at=$7,
         occupies_slot=$8,ciphertext=$9,related_id=$10,version=version+1 WHERE clinic_id=$1 AND id=$2 AND module=$3`,
        values,
      );
    } else {
      await db.query(
        `INSERT INTO clinic_entries (clinic_id,id,module,patient_id,professional_id,starts_at,ends_at,occupies_slot,ciphertext,related_id,created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [...values, actor.id],
      );
      if (module === 'patients' && scoped(actor, module)) {
        await db.query('INSERT INTO clinic_patient_links VALUES ($1,$2,$3)', [
          clinicId,
          id,
          actor.id,
        ]);
      }
    }
    await this.auditPatients(
      db,
      actor,
      previous ? 'clinic.entry.updated' : 'clinic.entry.created',
      module,
      id,
      [module === 'patients' ? id : patientId, previous?.patient_id],
    );
    return { id, version: (previous?.version ?? 0) + 1 };
  }

  async prepareReminder(db: PoolClient, actor: Actor, id: string, version: number) {
    requireAccess(actor, 'schedule', 'write');
    requireAccess(actor, 'patients', 'read');
    const entry = await lookup(db, actor.clinicId, 'schedule', id);
    if (!entry.patient_id || (scoped(actor, 'schedule') && entry.professional_id !== actor.id))
      throw errors.forbidden();
    await checkLink(db, actor, 'schedule', entry.patient_id);
    const data = schemas.schedule.parse(this.decrypt(actor.clinicId, entry));
    if (
      entry.version !== version ||
      !['scheduled', 'confirmed'].includes(data.status) ||
      Date.parse(data.startsAt) <= Date.now()
    )
      throw errors.conflict('Confira a situação e o horário na agenda atualizada.');
    const patient = this.decrypt(
      actor.clinicId,
      await lookup(db, actor.clinicId, 'patients', entry.patient_id),
    );
    if (
      patient.status !== 'active' ||
      patient.reminderChannel !== 'whatsapp' ||
      typeof patient.phone !== 'string' ||
      !/^\+[1-9]\d{7,14}$/.test(patient.phone)
    )
      throw errors.forbidden();
    await this.auditPatients(db, actor, 'clinic.reminder.prepared', 'schedule', id, [
      entry.patient_id,
    ]);
    return {
      phone: patient.phone,
      message:
        'Olá! Você tem um horário reservado. Para confirmar ou solicitar uma alteração, entre em contato com a equipe.',
    };
  }

  private async available(
    db: PoolClient,
    clinicId: string,
    entry: Entry,
    startsAt: string,
    endsAt: string,
  ) {
    const result = await db.query(
      `SELECT 1 FROM clinic_entries WHERE clinic_id=$1 AND id<>$2 AND occupies_slot
    AND (professional_id=$3 OR patient_id=$4) AND starts_at<$6 AND ends_at>$5 LIMIT 1`,
      [clinicId, entry.id, entry.professional_id, entry.patient_id, startsAt, endsAt],
    );
    return !result.rowCount;
  }

  async reservationInvite(
    db: PoolClient,
    actor: Actor,
    id: string,
    input: {
      version: number;
      action: 'issue' | 'revoke' | 'video';
      room?: string | undefined;
      alternatives?: string[] | undefined;
    },
  ) {
    requireAccess(actor, 'schedule', 'write');
    const entry = await lookup(db, actor.clinicId, 'schedule', id);
    if (scoped(actor, 'schedule') && entry.professional_id !== actor.id) throw errors.forbidden();
    await checkLink(db, actor, 'schedule', entry.patient_id);
    const data = schemas.schedule.parse(this.decrypt(actor.clinicId, entry));
    const video = input.action === 'video';
    let roomUrl: string | undefined;
    if (video) {
      if (!this.videoOrigin || !input.room)
        throw errors.badRequest('Configure a plataforma autorizada e informe a sala.');
      const room = new URL(input.room);
      if (
        room.origin !== this.videoOrigin ||
        room.protocol !== 'https:' ||
        room.username ||
        room.password ||
        room.hash ||
        room.search ||
        room.origin !== 'https://meet.google.com' ||
        !/^\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(room.pathname) ||
        room.href.length > 400
      )
        throw errors.badRequest(
          'Use um link do Google Meet no formato https://meet.google.com/abc-defg-hij, sem parâmetros.',
        );
      roomUrl = room.href;
    } else if (input.room) throw errors.badRequest('Use a ação de teleconsulta.');
    const expires = Math.min(
      Date.now() + 24 * 60 * 60 * 1000,
      Date.parse(video || input.action === 'revoke' ? data.endsAt : data.startsAt),
    );
    if (
      entry.version !== input.version ||
      (input.action === 'revoke'
        ? !['scheduled', 'confirmed'].includes(data.status)
        : data.status !== (video ? 'confirmed' : 'scheduled')) ||
      expires <= Date.now() ||
      (video && Date.parse(data.startsAt) >= expires)
    )
      throw errors.conflict(
        'Atualize a agenda. A confirmação exige um horário agendado e a teleconsulta exige um horário confirmado nas próximas 24 horas ou em andamento.',
      );
    const alternatives: string[] = [];
    const duration = Date.parse(data.endsAt) - Date.parse(data.startsAt);
    for (const value of input.alternatives ?? []) {
      const start = new Date(value).toISOString();
      const end = new Date(Date.parse(start) + duration).toISOString();
      if (
        input.action !== 'issue' ||
        Date.parse(start) <= Date.now() ||
        Date.parse(start) === Date.parse(data.startsAt) ||
        alternatives.includes(start) ||
        end.length !== 24
      )
        throw errors.badRequest('Escolha horários futuros distintos.');
      if (!(await this.available(db, actor.clinicId, entry, start, end)))
        throw errors.conflict('Uma das alternativas já está ocupada.');
      alternatives.push(start);
    }
    const version = entry.version + 1;
    await db.query('UPDATE clinic_entries SET version=version+1 WHERE clinic_id=$1 AND id=$2', [
      actor.clinicId,
      id,
    ]);
    await this.auditPatients(db, actor, 'clinic.invitation.' + input.action, 'schedule', id, [
      entry.patient_id,
    ]);
    if (input.action === 'revoke') return { version, invitation: null, expiresAt: null };
    const invitation = this.cipher
      .seal('healthly/appointment/v1', {
        clinicId: actor.clinicId,
        id,
        issuer: actor.id,
        room: roomUrl,
        alternatives,
        version,
        expires,
      })
      .toString('base64url');
    return { version, invitation, expiresAt: new Date(expires).toISOString() };
  }

  async reservationResponse(input: {
    invitation: string;
    action: 'view' | 'confirm';
    choice?: string | undefined;
  }) {
    let claim: {
      clinicId: string;
      id: string;
      issuer: string;
      version: number;
      expires: number;
      alternatives?: string[];
      room?: string;
    };
    try {
      const encrypted = Buffer.from(input.invitation, 'base64url');
      if (encrypted.toString('base64url') !== input.invitation) throw errors.notFound();
      claim = this.cipher.open('healthly/appointment/v1', encrypted) as typeof claim;
    } catch {
      throw errors.notFound();
    }
    const { clinicId, id, issuer, version, expires } = claim;
    return this.database.transaction(async (db) => {
      await serialize(db, clinicId, true);
      if (expires <= Date.now()) throw errors.notFound();
      const entry = await lookup(db, clinicId, 'schedule', id);
      if (entry.version !== version || !entry.patient_id) throw errors.notFound();
      const permission = await db.query(
        `SELECT 1 FROM clinic_staff s JOIN clinics c ON c.id=s.clinic_id
        LEFT JOIN clinic_roles r ON (s.clinic_id,s.role_id)=(r.clinic_id,r.id)
        WHERE c.status='active' AND s.clinic_id=$1 AND s.id=$2 AND s.active
        AND (s.role_id IS NULL OR (r.permissions->>'schedule'='write' AND
        (NOT r.linked_patients_only OR (s.id=$3 AND EXISTS(
          SELECT 1 FROM clinic_patient_links WHERE clinic_id=$1 AND patient_id=$4 AND staff_id=s.id)))))
        AND EXISTS (SELECT 1 FROM clinic_staff WHERE clinic_id=$1 AND id=$3 AND active)`,
        [clinicId, issuer, entry.professional_id, entry.patient_id],
      );
      if (!permission.rowCount) throw errors.notFound();
      const raw = this.decrypt(clinicId, entry);
      const data = schemas.schedule.parse(raw);
      if (claim.room) {
        if (
          input.action !== 'view' ||
          input.choice ||
          data.status !== 'confirmed' ||
          new URL(claim.room).origin !== this.videoOrigin ||
          Date.parse(data.endsAt) <= Date.now()
        )
          throw errors.notFound();
        const availableAt = Date.parse(data.startsAt) - 15 * 60000;
        const ready = Date.now() >= availableAt;
        await db.query(
          `INSERT INTO audit_events(clinic_id,action,resource_type,resource_id,result,metadata)
          VALUES ($1,$2,'schedule',$3,'success',$4)`,
          [
            clinicId,
            ready ? 'clinic.video.disclosed' : 'clinic.video.waiting',
            id,
            {
              source: 'invitation',
              patientKeys: [this.cipher.auditPatient(clinicId, entry.patient_id)],
            },
          ],
        );
        return {
          startsAt: data.startsAt,
          endsAt: data.endsAt,
          confirmed: true,
          video: {
            availableAt: new Date(availableAt).toISOString(),
            room: ready ? claim.room : null,
          },
        };
      }
      if (data.status !== 'scheduled' || Date.parse(data.startsAt) <= Date.now())
        throw errors.notFound();
      const alternatives: { startsAt: string; endsAt: string }[] = [];
      const duration = Date.parse(data.endsAt) - Date.parse(data.startsAt);
      for (const startsAt of claim.alternatives ?? []) {
        const endsAt = new Date(Date.parse(startsAt) + duration).toISOString();
        if (
          Date.parse(startsAt) > Date.now() &&
          (await this.available(db, clinicId, entry, startsAt, endsAt))
        )
          alternatives.push({ startsAt, endsAt });
      }
      const chosen = input.choice
        ? alternatives.find((slot) => slot.startsAt === input.choice)
        : data;
      if (!chosen || (input.action === 'view' && input.choice))
        throw errors.conflict('Horário indisponível. Consulte as opções novamente.');
      if (input.action === 'confirm') {
        await db.query(
          'UPDATE clinic_entries SET ciphertext=$3,version=version+1,starts_at=$4,ends_at=$5 WHERE clinic_id=$1 AND id=$2',
          [
            clinicId,
            id,
            this.cipher.seal(prefix(clinicId, id, 'schedule'), {
              ...raw,
              startsAt: chosen.startsAt,
              endsAt: chosen.endsAt,
              status: 'confirmed',
            }),
            chosen.startsAt,
            chosen.endsAt,
          ],
        );
      }
      await db.query(
        `INSERT INTO audit_events(clinic_id,action,resource_type,resource_id,result,metadata)
        VALUES ($1,$2,'schedule',$3,'success',$4)`,
        [
          clinicId,
          'clinic.invitation.' + input.action,
          id,
          {
            source: 'invitation',
            patientKeys: [this.cipher.auditPatient(clinicId, entry.patient_id)],
          },
        ],
      );
      return {
        startsAt: chosen.startsAt,
        endsAt: chosen.endsAt,
        ...(input.action === 'view' && alternatives.length ? { alternatives } : {}),
        confirmed: input.action === 'confirm',
      };
    });
  }

  private async paidAmount(db: PoolClient, clinicId: string, charge: Entry) {
    const { rows } = await db.query<Entry>(
      `SELECT ${entryColumns} FROM clinic_entries WHERE clinic_id=$1 AND module='payments' AND related_id=$2`,
      [clinicId, charge.id],
    );
    return rows.reduce((total, payment) => {
      const data = this.decrypt(clinicId, payment);
      return total + Number(data.amount);
    }, 0);
  }

  async researchList(db: PoolClient, actor: Actor, q: z.infer<typeof researchQuery>) {
    requireAccess(actor, 'research', 'read');
    const { rows } = await db.query<{
      id: string;
      protocol_id: string;
      created_at: Date;
      ciphertext: Buffer;
    }>(
      `
      SELECT r.id,r.protocol_id,r.created_at,r.ciphertext FROM clinic_research r
      WHERE r.clinic_id=$1 AND (($2::uuid IS NOT NULL AND r.protocol_id=$2)
        OR ($2 IS NULL AND NOT EXISTS (SELECT 1 FROM clinic_research n WHERE n.clinic_id=r.clinic_id AND n.previous_id=r.id)))
      AND ($3::uuid IS NULL OR r.sequence < (SELECT sequence FROM clinic_research WHERE clinic_id=$1 AND id=$3 AND ($2 IS NULL OR protocol_id=$2)))
      ORDER BY r.sequence DESC LIMIT 51`,
      [actor.clinicId, q.protocolId ?? null, q.before ?? null],
    );
    const items = rows.slice(0, 50).map((r) => ({
      ...this.cipher.open(
        [actor.clinicId, 'research', r.protocol_id, r.id].join('/'),
        r.ciphertext,
      ),
      id: r.id,
      protocolId: r.protocol_id,
      createdAt: r.created_at,
    }));
    await audit(
      db,
      actor,
      q.protocolId ? 'clinic.research.history' : 'clinic.research.listed',
      'research',
      q.protocolId,
    );
    return { items, next: rows.length > 50 ? items.at(-1)?.id : null };
  }

  async researchReviews(db: PoolClient, actor: Actor, q: z.infer<typeof reviewQuery>) {
    requireAccess(actor, 'research', 'read');
    const totals = { overdue: 0, today: 0, upcoming: 0 };
    const items: z.infer<typeof reviewItem>[] = [];
    const key = (row: z.infer<typeof reviewItem>) => row.reviewOn + '_' + row.protocolId;
    // Dates and decisions are encrypted. Scan the current versions in a single
    // snapshot and retain only the earliest page plus one lookahead row.
    await db.query(
      `DECLARE research_agenda NO SCROLL CURSOR FOR
      SELECT r.id,r.protocol_id,r.ciphertext FROM clinic_research r
      WHERE r.clinic_id=$1 AND NOT EXISTS
        (SELECT 1 FROM clinic_research n WHERE n.clinic_id=r.clinic_id AND n.previous_id=r.id)`,
      [actor.clinicId],
    );
    for (;;) {
      const { rows } = await db.query<{ id: string; protocol_id: string; ciphertext: Buffer }>(
        'FETCH FORWARD 100 FROM research_agenda',
      );
      for (const row of rows) {
        const snapshot = this.cipher.open(
          [actor.clinicId, 'research', row.protocol_id, row.id].join('/'),
          row.ciphertext,
        ) as ResearchSnapshot;
        const reviewOn = snapshot.opinion?.reviewOn;
        if (snapshot.status !== 'approved' || !reviewOn || reviewOn > q.through) continue;
        const timing = reviewOn < q.asOf ? 'overdue' : reviewOn === q.asOf ? 'today' : 'upcoming';
        totals[timing]++;
        const { title, revision, investigator } = snapshot.plan;
        const item = {
          id: row.id,
          protocolId: row.protocol_id,
          title,
          revision,
          investigator,
          reviewOn,
          timing,
        } as const;
        const sortKey = key(item);
        if (q.after && sortKey <= q.after) continue;
        const index = items.findIndex((existing) => key(existing) > sortKey);
        if (index < 0) items.push(item);
        else items.splice(index, 0, item);
        if (items.length > 51) items.pop();
      }
      if (rows.length < 100) break;
    }
    await db.query('CLOSE research_agenda');
    await audit(db, actor, 'clinic.research.reviews', 'research');
    return { totals, items: items.slice(0, 50), next: items.length > 50 ? key(items[49]!) : null };
  }

  async researchChange(db: PoolClient, actor: Actor, input: ResearchEvent) {
    requireAccess(actor, 'research', 'write');
    const { clinicId } = actor;
    const { requestId, action } = input;
    const previous = action === 'register' ? null : input.previousId;
    const { rows } = await db.query<{
      id: string;
      author_id: string;
      protocol_id: string;
      ciphertext: Buffer;
      stale: boolean;
    }>(
      `
      SELECT r.*,EXISTS(SELECT 1 FROM clinic_research n WHERE n.clinic_id=r.clinic_id AND n.previous_id=r.id) AS stale
      FROM clinic_research r WHERE r.clinic_id=$1 AND r.id IN ($2,$3)`,
      [clinicId, requestId, previous],
    );
    const open = (row: (typeof rows)[number]) =>
      this.cipher.open(
        [clinicId, 'research', row.protocol_id, row.id].join('/'),
        row.ciphertext,
      ) as ResearchSnapshot;
    const replay = rows.find((r) => r.id === requestId);
    if (replay) {
      if (
        replay.author_id !== actor.id ||
        JSON.stringify(open(replay).event) !== JSON.stringify(input)
      )
        throw errors.conflict('Identificador já utilizado.');
      await audit(db, actor, 'clinic.research.replayed', 'research', replay.protocol_id);
      return { id: requestId, protocolId: replay.protocol_id };
    }
    const prior = rows.find((r) => r.id === previous);
    if (previous && !prior) throw errors.notFound();
    if (prior?.stale) throw errors.conflict('O protocolo mudou. Atualize o painel.');
    const protocolId = prior?.protocol_id ?? requestId;
    const body = nextResearch(input, actor.name, prior ? open(prior) : undefined);
    const encrypted = this.cipher.seal(
      [clinicId, 'research', protocolId, requestId].join('/'),
      body,
    );
    const result = await db.query(
      'INSERT INTO clinic_research(clinic_id,id,protocol_id,previous_id,author_id,ciphertext) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
      [clinicId, requestId, protocolId, previous, actor.id, encrypted],
    );
    if (!result.rowCount) throw errors.conflict('Atualize o protocolo antes de continuar.');
    await audit(db, actor, 'clinic.research.' + action, 'research', protocolId);
    return { id: requestId, protocolId };
  }

  async auditTrail(db: PoolClient, actor: Actor, query: z.infer<typeof auditQuery>) {
    requireOwner(actor);
    const { rows } = await db.query<{ id: string }>(
      `SELECT id::text AS id, created_at AS "createdAt", action, resource_type AS resource,
              resource_id AS "resourceId", result, metadata->>'staffId' AS "staffId",
       (SELECT name FROM clinic_staff s WHERE s.clinic_id=a.clinic_id AND s.id::text=a.metadata->>'staffId') AS "staffName"
       FROM audit_events a WHERE clinic_id=$1 AND action LIKE 'clinic.%'
       AND ($2::bigint IS NULL OR a.id<$2) AND ($3::text IS NULL OR result=$3)
       AND ($4::text IS NULL OR metadata->>'staffId'=$4)
       AND ($5::text IS NULL OR resource_id=$5)
       AND ($6::text IS NULL OR (metadata->'patientKeys') ? $6
         OR (NOT (metadata ? 'patientKeys') AND resource_id=$7::text
          AND (resource_type='patients' OR action='clinic.entry.listed')))
       ORDER BY a.id DESC LIMIT 51`,
      [
        actor.clinicId,
        query.before ?? null,
        query.result ?? null,
        query.staffId ?? null,
        query.resourceId ?? null,
        query.patientId ? this.cipher.auditPatient(actor.clinicId, query.patientId) : null,
        query.patientId ?? null,
      ],
    );
    await this.auditPatients(db, actor, 'clinic.audit.viewed', 'audit', undefined, [
      query.patientId,
    ]);
    return { items: rows.slice(0, 50), next: rows.length > 50 ? rows[49]!.id : null };
  }

  private async linkedRecordAccess(
    db: PoolClient,
    actor: Actor,
    patientId: string | undefined,
    write: boolean,
  ) {
    requireAccess(actor, 'patients', 'read');
    requireAccess(actor, 'records', write ? 'write' : 'read');
    if (patientId) await checkLink(db, actor, 'records', patientId);
  }

  async careSummary(
    db: PoolClient,
    actor: Actor,
    patient: string,
    q: z.infer<typeof summaryQuery>,
  ) {
    await this.linkedRecordAccess(db, actor, patient, false);
    const { rows } = await db.query<{
      id: string;
      version: number;
      previous_id: string | null;
      created_at: Date;
      ciphertext: Buffer;
    }>(
      `SELECT id,version,previous_id,created_at,ciphertext FROM clinic_care_summary
      WHERE clinic_id=$1 AND patient_id=$2 AND kind=$3 AND ($4::uuid IS NULL OR id=$4)
      ORDER BY version DESC LIMIT 1`,
      [actor.clinicId, patient, q.kind, q.id ?? null],
    );
    const row = rows[0];
    if (q.id && !row) throw errors.notFound();
    await audit(db, actor, 'clinic.summary.viewed', 'patients', patient);
    if (!row) return { entry: null };
    const { requestHash, ...data } = this.cipher.open(
      [actor.clinicId, 'summary', patient, q.kind, row.id].join('/'),
      row.ciphertext,
    );
    const result = summaryEntry.safeParse({
      ...data,
      id: row.id,
      previousId: row.previous_id,
      version: row.version,
      createdAt: row.created_at.toISOString(),
    });
    if (!result.success || result.data.kind !== q.kind) throw new Error('Resumo inconsistente');
    return { entry: result.data };
  }

  async compareSummary(
    db: PoolClient,
    actor: Actor,
    patient: string,
    q: z.infer<typeof summaryQuery>,
  ) {
    const { entry } = await this.careSummary(db, actor, patient, q);
    const previous = entry?.previousId
      ? (await this.careSummary(db, actor, patient, { kind: q.kind, id: entry.previousId })).entry
      : null;
    if (entry && (previous?.version ?? 0) + 1 !== entry.version)
      throw new Error('Revisões inconsistentes');
    await audit(db, actor, 'clinic.summary.compared', 'patients', patient);
    return { entry, previous, changes: entry && previous ? summaryChanges(previous, entry) : null };
  }

  async reviewSummary(
    db: PoolClient,
    actor: Actor,
    patient: string,
    input: z.infer<typeof summaryInput>,
  ) {
    await this.linkedRecordAccess(db, actor, patient, true);
    const { clinicId, id: author } = actor;
    const { requestId, previousId, ...data } = input;
    const context = [clinicId, 'summary', patient, input.kind, requestId].join('/');
    const requestHash = digest(JSON.stringify(input));
    const prior = await db.query(
      'SELECT ciphertext FROM clinic_care_summary WHERE clinic_id=$1 AND patient_id=$2 AND author_id=$3 AND kind=$4 AND id=$5',
      [clinicId, patient, author, input.kind, requestId],
    );
    if (prior.rows.length) {
      if (this.cipher.open(context, prior.rows[0].ciphertext).requestHash !== requestHash)
        throw errors.conflict('Identificador em uso.');
      await this.auditPatients(db, actor, 'clinic.summary.replayed', 'summary', requestId, [
        patient,
      ]);
      return { id: requestId };
    }
    const latest = await db.query<{ id: string; version: number }>(
      'SELECT id,version FROM clinic_care_summary WHERE clinic_id=$1 AND patient_id=$2 AND kind=$3 ORDER BY version DESC LIMIT 1',
      [clinicId, patient, input.kind],
    );
    const conflict = () =>
      errors.conflict('O resumo mudou. Recarregue e confira a revisão mais recente.');
    if ((latest.rows[0]?.id ?? null) !== previousId) throw conflict();
    const result = await db.query(
      `INSERT INTO clinic_care_summary(clinic_id,patient_id,author_id,id,kind,previous_id,version,ciphertext)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
      [
        clinicId,
        patient,
        author,
        requestId,
        input.kind,
        previousId,
        (latest.rows[0]?.version ?? 0) + 1,
        this.cipher.seal(context, { ...data, author: actor.name, requestHash }),
      ],
    );
    if (!result.rowCount) throw conflict();
    await this.auditPatients(db, actor, 'clinic.summary.reviewed', 'summary', requestId, [patient]);
    return { id: requestId };
  }

  async consents(db: PoolClient, actor: Actor, patient: string, before?: string) {
    await this.linkedRecordAccess(db, actor, patient, false);
    const { rows } = await db.query<{
      id: string;
      author_id: string;
      created_at: Date;
      ciphertext: Buffer;
    }>(
      `
      SELECT id,author_id,created_at,ciphertext FROM clinic_consents
      WHERE clinic_id=$1 AND patient_id=$2 AND ($3::uuid IS NULL OR
      (created_at,id)<(SELECT created_at,id FROM clinic_consents WHERE clinic_id=$1 AND patient_id=$2 AND id=$3))
      ORDER BY created_at DESC,id DESC LIMIT 51`,
      [actor.clinicId, patient, before ?? null],
    );
    const items = rows.slice(0, 50).map((row) => {
      const { requestHash, ...data } = this.cipher.open(
        [actor.clinicId, 'consent', patient, row.id].join('/'),
        row.ciphertext,
      );
      return { ...data, id: row.id, own: row.author_id === actor.id, createdAt: row.created_at };
    });
    await audit(db, actor, 'clinic.consent.listed', 'patients', patient);
    return { items, next: rows.length > 50 ? items.at(-1)?.id : null };
  }

  async recordConsent(
    db: PoolClient,
    actor: Actor,
    patient: string,
    input: z.infer<typeof consentInput>,
  ) {
    await this.linkedRecordAccess(db, actor, patient, true);
    const { clinicId, id: author } = actor;
    const { requestId, ...data } = input;
    const context = [clinicId, 'consent', patient, requestId].join('/');
    const requestHash = digest(JSON.stringify(input));
    const existing = await db.query(
      'SELECT ciphertext FROM clinic_consents WHERE clinic_id=$1 AND patient_id=$2 AND author_id=$3 AND id=$4',
      [clinicId, patient, author, requestId],
    );
    if (existing.rows.length) {
      if (this.cipher.open(context, existing.rows[0].ciphertext).requestHash !== requestHash)
        throw errors.conflict('Identificador em uso.');
      await this.auditPatients(db, actor, 'clinic.consent.replayed', 'consent', requestId, [
        patient,
      ]);
      return { id: requestId };
    }
    if (data.action === 'revoke') {
      const target = await db.query(
        'SELECT ciphertext FROM clinic_consents WHERE clinic_id=$1 AND patient_id=$2 AND id=$3 AND revokes IS NULL',
        [clinicId, patient, data.revokes],
      );
      if (!target.rowCount) throw errors.notFound();
      const prior = this.cipher.open(
        [clinicId, 'consent', patient, data.revokes].join('/'),
        target.rows[0].ciphertext,
      );
      if (prior.action !== 'grant' || String(prior.decidedOn) > data.decidedOn)
        throw errors.conflict('Confira a concessão e a data.');
    }
    const result = await db.query(
      `INSERT INTO clinic_consents(clinic_id,id,patient_id,author_id,revokes,ciphertext)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
      [
        clinicId,
        requestId,
        patient,
        author,
        data.action === 'revoke' ? data.revokes : null,
        this.cipher.seal(context, { ...data, author: actor.name, requestHash }),
      ],
    );
    if (!result.rowCount)
      throw errors.conflict('Confira o histórico antes de registrar novamente.');
    await this.auditPatients(db, actor, 'clinic.consent.' + data.action, 'consent', requestId, [
      patient,
    ]);
    return { id: requestId };
  }

  async observations(db: PoolClient, actor: Actor, patient: string, before?: string) {
    await this.linkedRecordAccess(db, actor, patient, false);
    const { rows } = await db.query<{
      id: string;
      author_id: string;
      created_at: Date;
      ciphertext: Buffer;
    }>(
      `
      SELECT id,author_id,created_at,ciphertext FROM clinic_observations
      WHERE clinic_id=$1 AND patient_id=$2 AND ($3::uuid IS NULL OR
      (created_at,id)<(SELECT created_at,id FROM clinic_observations WHERE clinic_id=$1 AND patient_id=$2 AND id=$3))
      ORDER BY created_at DESC,id DESC LIMIT 51`,
      [actor.clinicId, patient, before ?? null],
    );
    const items = rows.slice(0, 50).map((row) => {
      const { requestHash, ...data } = this.cipher.open(
        [actor.clinicId, 'observation', patient, row.id].join('/'),
        row.ciphertext,
      );
      return { ...data, id: row.id, own: row.author_id === actor.id, createdAt: row.created_at };
    });
    await audit(db, actor, 'clinic.observation.listed', 'patients', patient);
    return { items, next: rows.length > 50 ? items.at(-1)?.id : null };
  }

  async compareObservations(
    db: PoolClient,
    actor: Actor,
    patient: string,
    q: z.infer<typeof observationPair>,
  ) {
    await this.linkedRecordAccess(db, actor, patient, false);
    const { rows } = await db.query<{ id: string; ciphertext: Buffer }>(
      `SELECT m.id,m.ciphertext FROM clinic_observations m
       WHERE m.clinic_id=$1 AND m.patient_id=$2 AND m.id IN ($3,$4) AND m.voids IS NULL
       AND NOT EXISTS (SELECT 1 FROM clinic_observations v
         WHERE v.clinic_id=m.clinic_id AND v.patient_id=m.patient_id AND v.voids=m.id)`,
      [actor.clinicId, patient, q.first, q.last],
    );
    const read = (id: string) => {
      const row = rows.find((entry) => entry.id === id);
      if (!row) throw errors.notFound();
      const payload = this.cipher.open(
        [actor.clinicId, 'observation', patient, id].join('/'),
        row.ciphertext,
      );
      const result = observationInput.options[0]
        .pick({
          indicator: true,
          method: true,
          unit: true,
          value: true,
          observedOn: true,
          action: true,
        })
        .strip()
        .safeParse(payload);
      if (!result.success) throw new Error('Medida inconsistente');
      return result.data;
    };
    const first = read(q.first),
      last = read(q.last);
    if (
      first.indicator !== last.indicator ||
      first.method !== last.method ||
      first.unit !== last.unit ||
      first.observedOn >= last.observedOn
    )
      throw errors.badRequest('Selecione datas crescentes e o mesmo indicador, método e unidade.');
    await audit(db, actor, 'clinic.observation.compared', 'patients', patient);
    return { ...q, delta: measurementDelta(first.value, last.value), unit: first.unit };
  }

  async recordObservation(
    db: PoolClient,
    actor: Actor,
    patient: string,
    input: z.infer<typeof observationInput>,
  ) {
    await this.linkedRecordAccess(db, actor, patient, true);
    const { clinicId, id: author } = actor;
    const { requestId, ...data } = input;
    const context = [clinicId, 'observation', patient, requestId].join('/');
    const requestHash = digest(JSON.stringify(input));
    const existing = await db.query(
      'SELECT ciphertext FROM clinic_observations WHERE clinic_id=$1 AND patient_id=$2 AND author_id=$3 AND id=$4',
      [clinicId, patient, author, requestId],
    );
    if (existing.rows.length) {
      if (this.cipher.open(context, existing.rows[0].ciphertext).requestHash !== requestHash)
        throw errors.conflict('Identificador em uso.');
      await this.auditPatients(db, actor, 'clinic.observation.replayed', 'observation', requestId, [
        patient,
      ]);
      return { id: requestId };
    }
    if (data.action === 'void') {
      const target = await db.query(
        'SELECT id FROM clinic_observations WHERE clinic_id=$1 AND patient_id=$2 AND author_id=$3 AND id=$4 AND voids IS NULL',
        [clinicId, patient, author, data.voids],
      );
      if (!target.rowCount) throw errors.notFound();
    }
    const result = await db.query(
      `INSERT INTO clinic_observations(clinic_id,id,patient_id,author_id,voids,ciphertext)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
      [
        clinicId,
        requestId,
        patient,
        author,
        data.action === 'void' ? data.voids : null,
        this.cipher.seal(context, { ...data, author: actor.name, requestHash }),
      ],
    );
    if (!result.rowCount)
      throw errors.conflict('Confira o histórico antes de registrar novamente.');
    await this.auditPatients(
      db,
      actor,
      'clinic.observation.' + data.action,
      'observation',
      requestId,
      [patient],
    );
    return { id: requestId };
  }

  async followUpTeam(db: PoolClient, actor: Actor, patientId: string) {
    await this.linkedRecordAccess(db, actor, patientId, true);
    const { rows } = await db.query(followUpTeamSql + ' ORDER BY s.name,s.id', [
      actor.clinicId,
      patientId,
    ]);
    await audit(db, actor, 'clinic.followup.team', 'patients', patientId);
    return rows;
  }

  async followUps(db: PoolClient, actor: Actor, q: z.infer<typeof followUpQuery>) {
    await this.linkedRecordAccess(db, actor, q.patientId, false);
    const { rows } = await db.query<FollowUpRow & { patient_cipher: Buffer; available: boolean }>(
      `
      WITH queue AS (
      SELECT f.*,to_char(f.due_date,'YYYY-MM-DD') AS due,p.ciphertext AS patient_cipher,
      EXISTS(SELECT 1 FROM clinic_patient_links k JOIN clinic_staff s
        ON (k.clinic_id,k.staff_id)=(s.clinic_id,s.id) LEFT JOIN clinic_roles r
        ON (s.clinic_id,s.role_id)=(r.clinic_id,r.id)
        WHERE k.clinic_id=f.clinic_id AND k.patient_id=f.patient_id AND k.staff_id=f.assignee_id
        AND s.active AND s.password_hash IS NOT NULL AND (s.role_id IS NULL OR (r.permissions->>'records'='write' AND r.permissions->>'patients' IN ('read','write')))) AS available
      FROM clinic_follow_ups f JOIN clinic_entries p ON p.clinic_id=f.clinic_id AND p.id=f.patient_id AND p.module='patients'
      JOIN clinic_patient_links l ON l.clinic_id=f.clinic_id AND l.patient_id=f.patient_id AND l.staff_id=$2
      WHERE f.clinic_id=$1 AND ($3::uuid IS NULL OR f.patient_id=$3)
      AND (($4::uuid IS NOT NULL AND f.task_id=$4) OR ($4 IS NULL AND
        NOT EXISTS(SELECT 1 FROM clinic_follow_ups n WHERE n.clinic_id=$1 AND n.previous_id=f.id)
        AND (f.state='open')=$5 AND (NOT $6::boolean OR f.assignee_id=$2)))
      AND ($7::uuid IS NULL OR (f.due_date,f.id)>(SELECT c.due_date,c.id FROM clinic_follow_ups c
        JOIN clinic_patient_links cl ON cl.clinic_id=c.clinic_id AND cl.patient_id=c.patient_id AND cl.staff_id=$2
        WHERE c.clinic_id=$1 AND c.id=$7))
      AND ($8::date IS NULL OR f.due_date >= $8)
      AND ($9::date IS NULL OR f.due_date <= $9)
      )
      SELECT * FROM queue WHERE NOT $10::boolean OR NOT available
      ORDER BY due_date,id LIMIT 51`,
      [
        actor.clinicId,
        actor.id,
        q.patientId ?? null,
        q.taskId ?? null,
        q.state === 'open',
        q.mine === 'true',
        q.after ?? null,
        q.dueFrom ?? null,
        q.dueTo ?? null,
        q.unavailable === 'true',
      ],
    );
    const items = rows.slice(0, 50).map((row) => {
      const person = this.cipher.open(
        prefix(actor.clinicId, row.patient_id, 'patients'),
        row.patient_cipher,
      );
      const { requestHash, ...body } = this.cipher.open(
        followContext(actor.clinicId, row.patient_id, row.id),
        row.ciphertext,
      );
      return {
        ...body,
        id: row.id,
        patientId: row.patient_id,
        taskId: row.task_id,
        patient: person.socialName || person.name,
        assigneeId: row.assignee_id,
        available: row.available,
        state: row.state,
        dueDate: row.due,
        createdAt: row.created_at,
      };
    });
    await this.auditPatients(
      db,
      actor,
      q.taskId ? 'clinic.followup.history' : 'clinic.followup.listed',
      'patients',
      q.patientId,
      items.map((item) => item.patientId),
    );
    return { items, next: rows.length > 50 ? items.at(-1)?.id : null };
  }

  async changeFollowUp(
    db: PoolClient,
    actor: Actor,
    patientId: string,
    input: z.infer<typeof followUpInput>,
  ) {
    await this.linkedRecordAccess(db, actor, patientId, true);
    const { clinicId } = actor;
    const { requestId, action } = input;
    const requestHash = digest(JSON.stringify(input));
    const replay = await db.query<{ ciphertext: Buffer }>(
      'SELECT ciphertext FROM clinic_follow_ups WHERE clinic_id=$1 AND patient_id=$2 AND id=$3 AND author_id=$4',
      [clinicId, patientId, requestId, actor.id],
    );
    if (replay.rows[0]) {
      if (
        this.cipher.open(followContext(clinicId, patientId, requestId), replay.rows[0].ciphertext)
          .requestHash !== requestHash
      )
        throw errors.conflict('Identificador em uso.');
      await this.auditPatients(db, actor, 'clinic.followup.replayed', 'followup', requestId, [
        patientId,
      ]);
      return { id: requestId };
    }
    let previous: FollowUpRow | undefined;
    let snapshot: Record<string, unknown>;
    if (input.action === 'create') {
      snapshot = { description: input.description, kind: input.kind, version: 1 };
    } else {
      const result = await db.query<FollowUpRow & { superseded: boolean }>(
        `SELECT f.*,to_char(due_date,'YYYY-MM-DD') AS due,
        EXISTS(SELECT 1 FROM clinic_follow_ups n WHERE n.clinic_id=$1 AND n.previous_id=f.id) AS superseded
        FROM clinic_follow_ups f WHERE clinic_id=$1 AND patient_id=$2 AND id=$3`,
        [clinicId, patientId, input.previousId],
      );
      const row = result.rows[0];
      if (!row) throw errors.notFound();
      if (row.superseded || row.state !== 'open')
        throw errors.conflict('A pendência mudou. Atualize a lista.');
      if (
        (action === 'done' ||
          action === 'accept' ||
          action === 'attempt' ||
          action === 'review' ||
          action === 'receive' ||
          action === 'correct' ||
          action === 'assess') &&
        row.assignee_id !== actor.id
      )
        throw errors.forbidden();
      previous = row;
      snapshot = this.cipher.open(followContext(clinicId, patientId, row.id), row.ciphertext);
      Object.assign(snapshot, { progress: input.progress, version: Number(snapshot.version) + 1 });
    }
    let due = input.action === 'assess' ? input.dueDate : previous?.due;
    let assignee = previous?.assignee_id;
    if (input.action === 'create' || input.action === 'update') {
      const team = await db.query<{ name: string }>(followUpTeamSql + ' AND s.id=$3', [
        clinicId,
        patientId,
        input.assigneeId,
      ]);
      if (!team.rows[0])
        throw errors.badRequest(
          'Escolha um responsável ativo e vinculado com permissão de escrita.',
        );
      due = input.dueDate;
      assignee = input.assigneeId;
      snapshot.assignee = team.rows[0].name;
    }
    Object.assign(
      snapshot,
      goalState(input, snapshot, actor.name),
      examState(input, snapshot, actor.name),
      referralState(
        input,
        snapshot,
        input.action === 'update' && previous?.assignee_id !== assignee,
      ),
      { author: actor.name, action, requestHash },
    );
    const result = await db.query(
      `INSERT INTO clinic_follow_ups(clinic_id,id,patient_id,task_id,previous_id,assignee_id,author_id,due_date,state,ciphertext)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
      [
        clinicId,
        requestId,
        patientId,
        previous?.task_id ?? requestId,
        previous?.id ?? null,
        assignee,
        actor.id,
        due,
        action === 'done' || action === 'cancelled' ? action : 'open',
        this.cipher.seal(followContext(clinicId, patientId, requestId), snapshot),
      ],
    );
    if (!result.rowCount) throw errors.conflict('A pendência mudou. Atualize a lista.');
    await this.auditPatients(db, actor, 'clinic.followup.' + action, 'followup', requestId, [
      patientId,
    ]);
    return { id: requestId };
  }

  async carePatients(db: PoolClient, actor: Actor, before?: string) {
    requireAccess(actor, 'records', 'read');
    requireAccess(actor, 'patients', 'read');
    const { rows } = await db.query<Entry>(
      `SELECT ${entryColumns} FROM clinic_entries e
       WHERE e.clinic_id=$1 AND e.module='patients' AND ($3::uuid IS NULL OR e.id<$3)
       AND EXISTS(SELECT 1 FROM clinic_patient_links l WHERE l.clinic_id=e.clinic_id AND l.patient_id=e.id AND l.staff_id=$2)
       ORDER BY e.id DESC LIMIT 101`,
      [actor.clinicId, actor.id, before ?? null],
    );
    const items = rows.slice(0, 100).map((row) => {
      const patient = this.decrypt(actor.clinicId, row);
      return { id: row.id, name: patient.socialName || patient.name, birthDate: patient.birthDate };
    });
    await this.auditPatients(
      db,
      actor,
      'clinic.care.directory',
      'patients',
      undefined,
      items.map((item) => item.id),
    );
    return { items, next: rows.length > 100 ? items.at(-1)?.id : null };
  }

  templates(actor: Actor) {
    requireAccess(actor, 'records', 'read');
    return catalog(actor.discipline);
  }

  private async checkReportAccess(db: PoolClient, actor: Actor, patientId: string, write: boolean) {
    requireAccess(actor, 'patients', 'read');
    requireAccess(actor, 'records', write ? 'write' : 'read');
    requireAccess(actor, 'careReports', write ? 'write' : 'read');
    await checkLink(db, actor, 'records', patientId);
  }

  private reportContext(actor: Actor, patientId: string, id: string) {
    return [actor.clinicId, 'care-report', actor.id, patientId, id].join('/');
  }

  async careReports(db: PoolClient, actor: Actor, patientId: string, before?: string) {
    await this.checkReportAccess(db, actor, patientId, false);
    const { rows } = await db.query<{
      id: string;
      createdAt: Date;
      ciphertext: Buffer;
      superseded: boolean;
    }>(
      `SELECT id,created_at AS "createdAt",ciphertext,
       EXISTS(SELECT 1 FROM clinic_care_reports n WHERE n.clinic_id=$1 AND n.author_id=$2 AND n.patient_id=$3 AND n.previous_id=r.id) AS superseded
       FROM clinic_care_reports r WHERE clinic_id=$1 AND author_id=$2 AND patient_id=$3
       AND ($4::uuid IS NULL OR (created_at,id)<(SELECT created_at,id FROM clinic_care_reports
         WHERE clinic_id=$1 AND author_id=$2 AND patient_id=$3 AND id=$4))
       ORDER BY created_at DESC,id DESC LIMIT 26`,
      [actor.clinicId, actor.id, patientId, before ?? null],
    );
    const items = rows.slice(0, 25).map(({ id, createdAt, ciphertext, superseded }) => ({
      id,
      createdAt,
      superseded,
      ...this.cipher.open(this.reportContext(actor, patientId, id), ciphertext),
    }));
    await audit(db, actor, 'clinic.report.listed', 'patients', patientId);
    return { items, next: rows.length > 25 ? items.at(-1)?.id : null };
  }

  private async currentReport(db: PoolClient, actor: Actor, patientId: string, id: string) {
    const { rows } = await db.query<{ ciphertext: Buffer; createdAt: Date; superseded: boolean }>(
      `
      SELECT ciphertext,created_at AS "createdAt",EXISTS(SELECT 1 FROM clinic_care_reports WHERE
        clinic_id=$1 AND author_id=$2 AND patient_id=$3 AND previous_id=$4) AS superseded
      FROM clinic_care_reports WHERE clinic_id=$1 AND author_id=$2 AND patient_id=$3 AND id=$4`,
      [actor.clinicId, actor.id, patientId, id],
    );
    const row = rows[0];
    if (!row) throw errors.notFound();
    if (row.superseded) throw errors.conflict('Versão substituída. Atualize os relatórios.');
    return {
      id,
      createdAt: row.createdAt,
      data: this.cipher.open(this.reportContext(actor, patientId, id), row.ciphertext),
    };
  }

  private async reportIdentity(db: PoolClient, actor: Actor, patientId: string) {
    if (!actor.registration)
      throw errors.badRequest('Cadastre a identificação profissional na equipe.');
    const patient = this.decrypt(
      actor.clinicId,
      await lookup(db, actor.clinicId, 'patients', patientId),
    );
    return {
      author: [actor.name, actor.discipline, actor.registration, actor.specialty]
        .filter(Boolean)
        .join(' · '),
      patient: patient.socialName || patient.name,
      birthDate: patient.birthDate,
    };
  }

  private async checkMedicalReport(
    db: PoolClient,
    actor: Actor,
    patientId: string,
    draft: Extract<ReportInput, { action: 'draft' }>['draft'],
  ) {
    if (draft.title !== medicalReportTitle) {
      if (draft.medical) throw errors.badRequest('Campos médicos incompatíveis com o documento.');
      return;
    }
    if (!draft.medical)
      throw errors.badRequest(
        'Preencha os dados específicos do relatório médico em uma nova versão.',
      );
    if (!/^CRM[- /]?[A-Z]{2}[ /-]+[0-9]+$/i.test(actor.registration?.trim() ?? ''))
      throw errors.badRequest('Confira o CRM no perfil. Use o formato CRM-UF número.');
    const diagnosis = draft.medical.diagnosis;
    if (!diagnosis) return;
    const result = await db.query<{ id: string; ciphertext: Buffer }>(
      'SELECT id,ciphertext FROM clinic_consents WHERE clinic_id=$1 AND patient_id=$2 ORDER BY created_at DESC,id DESC',
      [actor.clinicId, patientId],
    );
    const decisions = result.rows.map((row) => ({
      ...this.cipher.open([actor.clinicId, 'consent', patientId, row.id].join('/'), row.ciphertext),
      id: row.id,
    }));
    if (diagnosisGrant(decisions, draft.recipient, draft.purpose)?.id !== diagnosis.consentId)
      throw errors.conflict(
        'Confira a autorização vigente para o diagnóstico, o destinatário e a finalidade.',
      );
  }

  private async checkReportIdentity(
    db: PoolClient,
    actor: Actor,
    patientId: string,
    data: Record<string, unknown>,
  ) {
    const draft = data.draft as Extract<ReportInput, { action: 'draft' }>['draft'];
    await this.checkMedicalReport(db, actor, patientId, draft);
    if (psychologicalReport(draft.title) && !draft.validity)
      throw errors.conflict(
        'Crie uma nova versão e indique a validade do conteúdo antes de revisar ou imprimir.',
      );
    const identity = await this.reportIdentity(db, actor, patientId);
    if (Object.entries(identity).some(([key, value]) => data[key] !== value))
      throw errors.conflict(
        'A identificação mudou. Crie uma nova versão antes de revisar ou imprimir.',
      );
  }

  async checkBundle(db: PoolClient, actor: Actor, bundle: unknown) {
    requireOwner(actor);
    const result = inspectBundle(bundle);
    await audit(db, actor, 'clinic.rnds.checked', 'bundle');
    return result;
  }
  async tiss(db: PoolClient, actor: Actor, id: string, input: z.infer<typeof tissInput>) {
    requireAccess(actor, 'billing', 'write');
    const entry = await lookup(db, actor.clinicId, 'billing', id);
    await checkLink(db, actor, 'billing', entry.patient_id);
    const data = schemas.billing.parse(this.decrypt(actor.clinicId, entry));
    if (entry.version !== input.version || data.status === 'cancelled')
      throw errors.conflict('Confira a versão e a situação da cobrança.');
    const xml = consultationXML(input, data.amount);
    await this.auditPatients(db, actor, 'clinic.tiss.exported', 'billing', id, [entry.patient_id]);
    return { xml, sha256: digest(xml) };
  }
  async signReport(
    db: PoolClient,
    actor: Actor,
    p: string,
    id: string,
    input: z.infer<typeof signInput>,
  ) {
    await this.checkReportAccess(db, actor, p, true);
    const c = actor.clinicId;
    await this.auditPatients(db, actor, 'clinic.signature.' + input.action, 'report', id, [p]);
    if (input.action === 'withdraw') {
      const result = await db.query(
        'UPDATE clinic_signed_reports SET withdrawn_at=now() WHERE clinic_id=$1 AND author_id=$2 AND patient_id=$3 AND report_id=$4 AND withdrawn_at IS NULL',
        [c, actor.id, p, id],
      );
      if (!result.rowCount) throw errors.notFound();
      return { withdrawn: true };
    }
    const { data, createdAt } = await this.currentReport(db, actor, p, id);
    if (data.action !== 'review') throw errors.conflict('Revise o documento antes da assinatura.');
    await this.checkReportIdentity(db, actor, p, data);
    const recipient = (data.draft as { recipient: string }).recipient;
    if (
      recipient.trim().toLocaleLowerCase('pt-BR') !==
      String(data.patient).trim().toLocaleLowerCase('pt-BR')
    )
      throw errors.conflict(
        'Para liberar no portal, o destinatário deve ser o nome do paciente neste relatório.',
      );
    const document = JSON.stringify(
      {
        format: 'healthly-report-v1',
        clinic: c,
        id,
        reviewedAt: createdAt,
        author: data.author,
        patient: data.patient,
        birthDate: data.birthDate,
        version: data.version,
        draft: data.draft,
      },
      null,
      2,
    );
    if (input.action === 'prepare') return { document, sha256: digest(document) };
    if (input.action !== 'publish') throw errors.badRequest('Ação inválida.');
    const fingerprint = await verifyCMS(document, input.signature, this.pins[c + '/' + actor.id]);
    const result = await db.query(
      'INSERT INTO clinic_signed_reports(clinic_id,patient_id,author_id,report_id,ciphertext) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
      [
        c,
        p,
        actor.id,
        id,
        this.cipher.seal([c, p, 'signed', id].join('/'), {
          document,
          signature: input.signature,
          fingerprint,
        }),
      ],
    );
    if (!result.rowCount) throw errors.conflict('Versão já assinada. Crie uma nova versão.');
    return { fingerprint };
  }

  async printReport(db: PoolClient, actor: Actor, patientId: string, id: string) {
    await this.checkReportAccess(db, actor, patientId, true);
    const { data, createdAt } = await this.currentReport(db, actor, patientId, id);
    if (data.action !== 'review') throw errors.conflict('Revise esta versão antes de imprimir.');
    await this.checkReportIdentity(db, actor, patientId, data);
    await this.auditPatients(db, actor, 'clinic.report.print_requested', 'report', id, [patientId]);
    return { id, createdAt, ...data };
  }

  async changeReport(db: PoolClient, actor: Actor, patientId: string, input: ReportInput) {
    await this.checkReportAccess(db, actor, patientId, true);
    const { requestId, previousId, action } = input;
    const context = this.reportContext(actor, patientId, requestId);
    const scope = [actor.clinicId, actor.id, patientId, requestId];
    const existing = await db.query<{ ciphertext: Buffer }>(
      'SELECT ciphertext FROM clinic_care_reports WHERE clinic_id=$1 AND author_id=$2 AND patient_id=$3 AND id=$4',
      scope,
    );
    if (existing.rows[0]) {
      const snapshot = this.cipher.open(context, existing.rows[0].ciphertext);
      if (snapshot.requestHash !== digest(JSON.stringify(input)))
        throw errors.conflict('Identificador já usado.');
      await this.auditPatients(db, actor, 'clinic.report.replayed', 'report', requestId, [
        patientId,
      ]);
      return { id: requestId };
    }
    const previous = previousId
      ? await this.currentReport(db, actor, patientId, previousId)
      : undefined;
    if (
      previous?.data.action === 'deliver' ||
      (action === 'review' && previous?.data.action !== 'draft') ||
      (action === 'deliver' && previous?.data.action !== 'review')
    )
      throw errors.conflict('Etapa incompatível com esta versão.');
    if (
      action === 'deliver' &&
      previous &&
      Date.parse(input.delivery.deliveredAt) < previous.createdAt.getTime()
    )
      throw errors.badRequest('A entrega deve ocorrer após a revisão.');
    if (action === 'review' && previous)
      await this.checkReportIdentity(db, actor, patientId, previous.data);
    const snapshot: Record<string, unknown> = {
      ...previous?.data,
      previousId,
      action,
      requestHash: digest(JSON.stringify(input)),
    };
    if (action === 'draft') {
      if (psychologicalReport(input.draft.title) !== Boolean(input.draft.validity))
        throw errors.badRequest(
          'Informe a validade do conteúdo apenas em relatório ou laudo psicológico.',
        );
      if (!reportModels(actor.discipline).some((item) => item.title === input.draft.title))
        throw errors.badRequest('Modelo incompatível com a área.');
      if (
        input.draft.nutrition &&
        !/^CRN[ -]*\d+[ /.-]+\d+/i.test(actor.registration?.trim() ?? '')
      )
        throw errors.badRequest(
          'Informe o CRN com região e número no perfil profissional. Exemplo de formato: CRN-3 00000.',
        );
      await this.checkMedicalReport(db, actor, patientId, input.draft);
      const identity = await this.reportIdentity(db, actor, patientId);
      Object.assign(snapshot, {
        version: Number(previous?.data.version ?? 0) + 1,
        draft: input.draft,
        ...identity,
      });
    } else if (action === 'deliver') {
      const draft = previous?.data.draft as { title: string };
      const { interview, deliveredAt } = input.delivery;
      if (psychologicalReport(draft.title) !== Boolean(interview))
        throw errors.badRequest('Confira a entrevista devolutiva para o modelo desta versão.');
      if (
        interview?.status === 'held' &&
        Date.parse(interview.occurredAt) > Date.parse(deliveredAt)
      )
        throw errors.badRequest('A entrevista não pode ser posterior à entrega registrada.');
      snapshot.delivery = input.delivery;
    }
    await db.query(
      'INSERT INTO clinic_care_reports(clinic_id,author_id,patient_id,id,previous_id,ciphertext) VALUES ($1,$2,$3,$4,$5,$6)',
      [...scope, previousId ?? null, this.cipher.seal(context, snapshot)],
    );
    await this.auditPatients(db, actor, 'clinic.report.' + action, 'report', requestId, [
      patientId,
    ]);
    return { id: requestId };
  }

  private noteContext(actor: Actor, patientId: string, id: string) {
    return [actor.clinicId, 'restricted', actor.id, patientId, id].join('/');
  }

  async clinicalEntry(
    db: PoolClient,
    actor: Actor,
    patientId: string,
    entryId: string,
    restricted: boolean,
  ) {
    requireAccess(actor, 'records', 'read');
    await checkLink(db, actor, 'records', patientId);
    if (restricted) {
      const { rows } = await db.query<{ id: string; created_at: Date; ciphertext: Buffer }>(
        `SELECT id,created_at,ciphertext FROM clinic_restricted_notes
         WHERE clinic_id=$1 AND author_id=$2 AND patient_id=$3 AND id=$4`,
        [actor.clinicId, actor.id, patientId, entryId],
      );
      const entry = rows[0];
      if (!entry) throw errors.notFound();
      const data = this.cipher.open(this.noteContext(actor, patientId, entry.id), entry.ciphertext);
      await this.auditPatients(db, actor, 'clinic.restricted.viewed', 'restricted', entry.id, [
        patientId,
      ]);
      return { id: entry.id, createdAt: entry.created_at, data };
    }
    const { rows } = await db.query<Entry>(
      `SELECT ${entryColumns} FROM clinic_entries WHERE clinic_id=$1 AND module='records' AND patient_id=$2 AND id=$3`,
      [actor.clinicId, patientId, entryId],
    );
    const entry = rows[0];
    if (!entry) throw errors.notFound();
    const data = this.decrypt(actor.clinicId, entry);
    await this.auditPatients(db, actor, 'clinic.encounter.viewed', 'records', entry.id, [
      patientId,
    ]);
    return {
      id: entry.id,
      createdAt: entry.created_at,
      version: entry.version,
      professionalId: entry.professional_id,
      data,
    };
  }

  async restrictedNotes(db: PoolClient, actor: Actor, patientId: string, before?: string) {
    requireAccess(actor, 'records', 'read');
    await checkLink(db, actor, 'records', patientId);
    const { rows } = await db.query<{ id: string; createdAt: Date; ciphertext: Buffer }>(
      `SELECT id,created_at AS "createdAt",ciphertext FROM clinic_restricted_notes
       WHERE clinic_id=$1 AND author_id=$2 AND patient_id=$3
       AND ($4::uuid IS NULL OR (created_at,id)<(SELECT created_at,id FROM clinic_restricted_notes
         WHERE clinic_id=$1 AND author_id=$2 AND patient_id=$3 AND id=$4))
       ORDER BY created_at DESC,id DESC LIMIT 51`,
      [actor.clinicId, actor.id, patientId, before ?? null],
    );
    const items = rows.slice(0, 50).map(({ id, createdAt, ciphertext }) => ({
      id,
      createdAt,
      data: this.cipher.open(this.noteContext(actor, patientId, id), ciphertext),
    }));
    await audit(db, actor, 'clinic.restricted.listed', 'patients', patientId);
    return { items, next: rows.length > 50 ? items.at(-1)?.id : null };
  }

  async addRestrictedNote(
    db: PoolClient,
    actor: Actor,
    patientId: string,
    input: z.infer<typeof restrictedInput>,
  ) {
    requireAccess(actor, 'records', 'write');
    await checkLink(db, actor, 'records', patientId);
    const values = [actor.clinicId, actor.id, patientId, input.requestId];
    const scope = 'clinic_id=$1 AND author_id=$2 AND patient_id=$3 AND id=$4';
    const context = this.noteContext(actor, patientId, input.requestId);
    const existing = await db.query<{ ciphertext: Buffer }>(
      'SELECT ciphertext FROM clinic_restricted_notes WHERE ' + scope,
      values,
    );
    if (existing.rows[0]) {
      const old = this.cipher.open(context, existing.rows[0].ciphertext);
      if (old.body !== input.body || old.amendmentOf !== input.amendmentOf)
        throw errors.conflict('Operação já utilizada.');
      await this.auditPatients(
        db,
        actor,
        'clinic.restricted.replayed',
        'restricted',
        input.requestId,
        [patientId],
      );
      return { id: input.requestId };
    }
    if (input.amendmentOf) {
      const original = await db.query('SELECT 1 FROM clinic_restricted_notes WHERE ' + scope, [
        actor.clinicId,
        actor.id,
        patientId,
        input.amendmentOf,
      ]);
      if (!original.rowCount) throw errors.notFound();
    }
    const data = {
      body: input.body,
      amendmentOf: input.amendmentOf,
      author: [actor.name, actor.discipline, actor.registration, actor.specialty]
        .filter(Boolean)
        .join(' · '),
    };
    await db.query(
      `INSERT INTO clinic_restricted_notes(clinic_id,author_id,patient_id,id,amendment_of,ciphertext)
        VALUES($1,$2,$3,$4,$5,$6)`,
      [...values, input.amendmentOf ?? null, this.cipher.seal(context, data)],
    );
    await this.auditPatients(
      db,
      actor,
      input.amendmentOf ? 'clinic.restricted.amended' : 'clinic.restricted.created',
      'restricted',
      input.requestId,
      [patientId],
    );
    return { id: input.requestId };
  }

  async recordGroup(db: PoolClient, actor: Actor, input: z.infer<typeof groupSessionInput>) {
    await this.linkedRecordAccess(db, actor, undefined, true);
    const { clinicId, id: author } = actor;
    const { requestId, participants, ...shared } = input;
    for (const member of participants) await checkLink(db, actor, 'records', member.patientId);
    const context = [clinicId, 'group', author, requestId].join('/');
    const requestHash = digest(JSON.stringify(input));
    const existing = await db.query(
      'SELECT ciphertext FROM clinic_group_sessions WHERE clinic_id=$1 AND author_id=$2 AND id=$3',
      [clinicId, author, requestId],
    );
    if (existing.rowCount) {
      if (this.cipher.open(context, existing.rows[0].ciphertext).requestHash !== requestHash)
        throw errors.conflict('Identificador já utilizado.');
      await audit(db, actor, 'clinic.group.replayed', 'group', requestId);
      return { id: requestId, count: participants.length };
    }
    // A collective record never duplicates the individual narratives.
    const members = [];
    for (const { patientId, note } of participants) {
      const body = [
        'Atendimento em grupo',
        shared.heldOn + ' · ' + shared.duration + ' min',
        note,
      ].join('\n\n');
      const record = await this.save(db, actor, 'records', { patientId, body });
      members.push({ patientId, recordId: record.id });
    }
    const inserted = await db.query(
      'INSERT INTO clinic_group_sessions(clinic_id,id,author_id,ciphertext) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [
        clinicId,
        requestId,
        author,
        this.cipher.seal(context, { ...shared, author: actor.name, members, requestHash }),
      ],
    );
    if (!inserted.rowCount) throw errors.conflict('Identificador já utilizado.');
    await audit(db, actor, 'clinic.group.created', 'group', requestId);
    return { id: requestId, count: members.length };
  }

  private async requireGroup(db: PoolClient, actor: Actor, session: string, write: boolean) {
    await this.linkedRecordAccess(db, actor, undefined, write);
    const { rows } = await db.query(
      'SELECT ciphertext FROM clinic_group_sessions WHERE clinic_id=$1 AND author_id=$2 AND id=$3',
      [actor.clinicId, actor.id, session],
    );
    if (!rows.length) throw errors.notFound();
    const { members } = this.cipher.open(
      [actor.clinicId, 'group', actor.id, session].join('/'),
      rows[0].ciphertext,
    );
    if (!Array.isArray(members) || members.length < 2) throw errors.forbidden();
    for (const member of members) await checkLink(db, actor, 'records', member.patientId);
  }

  private amendmentContext(actor: Actor, session: string, id: string, version: number) {
    return [actor.clinicId, 'group-amendment', actor.id, session, id, version].join('/');
  }

  async groupAmendments(db: PoolClient, actor: Actor, session: string, before?: number) {
    await this.requireGroup(db, actor, session, false);
    const { rows } = await db.query<{
      id: string;
      version: number;
      created_at: Date;
      ciphertext: Buffer;
    }>(
      'SELECT id,version,created_at,ciphertext FROM clinic_group_amendments WHERE clinic_id=$1 AND session_id=$2 AND ($3::integer IS NULL OR version<$3) ORDER BY version DESC LIMIT 21',
      [actor.clinicId, session, before ?? null],
    );
    const items = rows.slice(0, 20).map((row) => {
      const { author, reason, body } = this.cipher.open(
        this.amendmentContext(actor, session, row.id, row.version),
        row.ciphertext,
      );
      return { id: row.id, version: row.version, createdAt: row.created_at, author, reason, body };
    });
    await audit(db, actor, 'clinic.group.amendments', 'group', session);
    return { items, next: rows.length > 20 ? items[19]!.version : null };
  }

  async amendGroup(
    db: PoolClient,
    actor: Actor,
    session: string,
    input: z.infer<typeof groupAmendInput>,
  ) {
    await this.requireGroup(db, actor, session, true);
    const { requestId: id, expectedVersion, reason, body } = input;
    const requestHash = digest(JSON.stringify(input));
    const previous = await db.query(
      'SELECT version,ciphertext FROM clinic_group_amendments WHERE clinic_id=$1 AND session_id=$2 AND id=$3',
      [actor.clinicId, session, id],
    );
    if (previous.rowCount) {
      const { version, ciphertext } = previous.rows[0];
      if (
        this.cipher.open(this.amendmentContext(actor, session, id, version), ciphertext)
          .requestHash !== requestHash
      )
        throw errors.conflict('Identificador já utilizado.');
      await audit(db, actor, 'clinic.group.amendment_replayed', 'group', session);
      return { id, version };
    }
    const version = expectedVersion + 1;
    const result = await db.query(
      `INSERT INTO clinic_group_amendments(clinic_id,session_id,id,version,ciphertext)
    SELECT $1,$2,$3,$4,$5 WHERE $4::integer=(SELECT COALESCE(MAX(version),0)+1 FROM clinic_group_amendments WHERE clinic_id=$1 AND session_id=$2)
    ON CONFLICT DO NOTHING`,
      [
        actor.clinicId,
        session,
        id,
        version,
        this.cipher.seal(this.amendmentContext(actor, session, id, version), {
          author: actor.name,
          reason,
          body,
          requestHash,
        }),
      ],
    );
    if (!result.rowCount)
      throw errors.conflict('Atualize o histórico e confira os adendos antes de salvar.');
    await audit(db, actor, 'clinic.group.amended', 'group', session);
    return { id, version };
  }

  async groupSessions(db: PoolClient, actor: Actor, before?: string) {
    await this.linkedRecordAccess(db, actor, undefined, false);
    const { clinicId, id: author } = actor;
    const links = await db.query<{ patient_id: string }>(
      'SELECT patient_id FROM clinic_patient_links WHERE clinic_id=$1 AND staff_id=$2',
      [clinicId, author],
    );
    const accessible = new Set(links.rows.map((row) => row.patient_id));
    const items = [];
    let cursor = before;
    while (items.length <= 20) {
      const { rows } = await db.query<{
        id: string;
        created_at: Date;
        ciphertext: Buffer;
        revision: number;
      }>(
        `
       SELECT id,created_at,ciphertext,COALESCE((SELECT MAX(version) FROM clinic_group_amendments a WHERE a.clinic_id=g.clinic_id AND a.session_id=g.id),0) AS revision FROM clinic_group_sessions g WHERE clinic_id=$1 AND author_id=$2
       AND ($3::uuid IS NULL OR (created_at,id)<(SELECT created_at,id FROM clinic_group_sessions WHERE clinic_id=$1 AND author_id=$2 AND id=$3))
       ORDER BY created_at DESC,id DESC LIMIT 25`,
        [clinicId, author, cursor ?? null],
      );
      for (const row of rows) {
        const { requestHash, members, ...shared } = this.cipher.open(
          [clinicId, 'group', author, row.id].join('/'),
          row.ciphertext,
        );
        if (
          Array.isArray(members) &&
          members.length >= 2 &&
          members.every((m) => accessible.has(m.patientId))
        )
          items.push({
            ...shared,
            members,
            revision: row.revision,
            id: row.id,
            createdAt: row.created_at,
          });
      }
      if (rows.length < 25) break;
      cursor = rows.at(-1)!.id;
    }
    await audit(db, actor, 'clinic.group.listed', 'group');
    return { items: items.slice(0, 20), next: items.length > 20 ? items[19]!.id : null };
  }

  async recordEncounter(
    db: PoolClient,
    actor: Actor,
    patientId: string,
    input: z.infer<typeof encounterInput>,
  ) {
    requireAccess(actor, 'records', 'write');
    await checkLink(db, actor, 'records', patientId);
    const template = this.templates(actor).find((item) => item.title === input.template);
    if (!template || Object.keys(input.fields).some((key) => !template.fields.includes(key)))
      throw errors.badRequest('Modelo ou campo incompatível com o perfil profissional.');
    const issue = encounterIssue(template.title, input.modality, input.fields);
    if (issue) throw errors.badRequest(issue);
    if (Object.values(input.fields).join('').length + (input.notes?.length ?? 0) < 10)
      throw errors.badRequest('Descreva o atendimento em pelo menos 10 caracteres.');
    const body = encounterText(
      template.title,
      input.occurredAt,
      input.modality,
      template.fields,
      input.fields,
      input.notes,
    );
    if (body.length > 20000)
      throw errors.badRequest('O registro completo excede 20.000 caracteres.');
    return this.save(
      db,
      actor,
      'records',
      { patientId, body, appointmentId: input.appointmentId },
      {
        requestId: input.requestId,
        encounter: {
          template: template.title,
          occurredAt: input.occurredAt,
          modality: input.modality,
          fields: Object.fromEntries(
            template.fields
              .filter((key) => input.fields[key])
              .map((key) => [key, input.fields[key]!]),
          ),
          notes: input.notes ?? '',
        },
      },
    );
  }

  async attendance(db: PoolClient, actor: Actor, q: z.infer<typeof attendanceQuery>) {
    requireAccess(actor, 'reports', 'read');
    requireAccess(actor, 'schedule', 'read');
    type Row = { id: string; professional_id: string; name: string; ciphertext: Buffer };
    const groups = new Map<
      string,
      { professionalId: string; professional: string; kind: string; status: string; count: number }
    >();
    let cursor: string | null = null;
    // Status and kind are encrypted. Process only authorized appointments in bounded batches.
    for (;;) {
      const result: { rows: Row[] } = await db.query<Row>(
        `
        SELECT e.id,e.professional_id,s.name,e.ciphertext FROM clinic_entries e
        JOIN clinic_staff s ON (s.clinic_id,s.id)=(e.clinic_id,e.professional_id)
        WHERE e.clinic_id=$1 AND e.module='schedule' AND e.starts_at>=$2 AND e.starts_at<$3
        AND (NOT $4::boolean OR (e.professional_id=$5 AND EXISTS(
          SELECT 1 FROM clinic_patient_links l WHERE l.clinic_id=e.clinic_id AND l.patient_id=e.patient_id AND l.staff_id=$5)))
        AND ($6::uuid IS NULL OR e.id>$6) ORDER BY e.id LIMIT 500`,
        [actor.clinicId, q.from, q.to, scoped(actor, 'schedule'), actor.id, cursor],
      );
      for (const row of result.rows) {
        const { kind, status } = schemas.schedule.parse(
          this.cipher.open(prefix(actor.clinicId, row.id, 'schedule'), row.ciphertext),
        );
        const key = [row.professional_id, kind, status].join('/');
        const group = groups.get(key) ?? {
          professionalId: row.professional_id,
          professional: row.name,
          kind,
          status,
          count: 0,
        };
        group.count++;
        groups.set(key, group);
      }
      if (result.rows.length < 500) break;
      cursor = result.rows.at(-1)!.id;
    }
    await audit(db, actor, 'clinic.attendance.viewed', 'reports');
    return { items: [...groups.values()] };
  }

  async reports(db: PoolClient, actor: Actor) {
    requireAccess(actor, 'reports', 'read');
    const stats: { module: Module; count: number }[] = [];
    for (const module of ['patients', 'schedule', 'billing', 'documents'] as const) {
      if (!can(actor, module, 'read')) continue;
      const { rows } = await db.query<{ count: number }>(
        `SELECT count(*)::integer AS count FROM clinic_entries e WHERE clinic_id=$1 AND module=$2
         AND (NOT $3::boolean OR EXISTS (SELECT 1 FROM clinic_patient_links l WHERE l.clinic_id=e.clinic_id
         AND l.patient_id=coalesce(e.patient_id,e.id) AND l.staff_id=$4))
         AND (NOT $5::boolean OR professional_id=$4)`,
        [
          actor.clinicId,
          module,
          scoped(actor, module),
          actor.id,
          module === 'schedule' && scoped(actor, module),
        ],
      );
      stats.push({ module, count: rows[0]?.count ?? 0 });
    }
    await audit(db, actor, 'clinic.reports.viewed', 'reports');
    return stats;
  }
}
