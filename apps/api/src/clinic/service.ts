import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { errors } from '../domain/errors.js';
import { PostgresDatabase } from '../repositories/postgres/database.js';
import { ClinicCipher, digest, hashPassword, token, verifyPassword } from './crypto.js';
import { schemas, teamModules, type Module, type Permissions, type RoleInput } from './schema.js';

type Access = 'none' | 'read' | 'write';
export type Actor = {
  clinicId: string;
  clinicName: string;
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
const writePermissions = Object.fromEntries(
  teamModules.map((key) => [key, ['team', 'reports'].includes(key) ? 'read' : 'write']),
) as Permissions;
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
  actor: Actor,
  action: string,
  resource: string,
  id?: string,
) {
  await db.query(
    `INSERT INTO audit_events (clinic_id, action, resource_type, resource_id, result, metadata)
     VALUES ($1, $2, $3, $4, 'success', jsonb_build_object('staffId', $5::text))`,
    [actor.clinicId, action, resource, id ?? null, actor.id],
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

export class ClinicService {
  private readonly cipher: ClinicCipher;

  constructor(
    private readonly database: PostgresDatabase,
    key: string,
  ) {
    this.cipher = new ClinicCipher(key);
  }

  async login(input: Login) {
    const { rows } = await this.database.query<{ id: string; password_hash: string }>(
      `SELECT s.id, s.password_hash FROM clinic_staff s JOIN clinics c ON c.id=s.clinic_id
       WHERE s.clinic_id=$1 AND s.username=$2 AND s.active AND c.status='active'`,
      [input.clinicId, input.username],
    );
    const person = rows[0];
    if (!(await verifyPassword(input.password, person?.password_hash)) || !person) {
      throw errors.unauthenticated();
    }
    return this.database.transaction(async (db) => {
      await serialize(db, input.clinicId, true);
      const { rowCount } = await db.query(
        `SELECT 1 FROM clinic_staff s JOIN clinics c ON c.id=s.clinic_id
         WHERE s.clinic_id=$1 AND s.id=$2 AND s.active AND c.status='active' AND s.password_hash=$3`,
        [input.clinicId, person.id, person.password_hash],
      );
      if (!rowCount) throw errors.unauthenticated();
      const session = token();
      await db.query(
        'DELETE FROM clinic_sessions WHERE clinic_id=$1 AND staff_id=$2 AND expires_at<=now()',
        [input.clinicId, person.id],
      );
      await db.query("INSERT INTO clinic_sessions VALUES ($1,$2,$3,now() + interval '8 hours')", [
        digest(session),
        input.clinicId,
        person.id,
      ]);
      return session;
    });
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
      const { rowCount } = await db.query(
        `UPDATE clinic_staff s SET password_hash=$4, activation_hash=NULL, activation_expires_at=NULL
         FROM clinics c WHERE c.id=s.clinic_id AND c.status='active' AND s.active
         AND s.clinic_id=$1 AND s.username=$2 AND s.activation_hash=$3 AND s.activation_expires_at>now()`,
        [input.clinicId, input.username, code, passwordHash],
      );
      if (!rowCount) throw errors.unauthenticated();
    });
  }

  async withSession<T>(
    session: string,
    write: boolean,
    work: (db: PoolClient, actor: Actor) => Promise<T>,
  ) {
    if (!/^[a-f0-9]{48}$/.test(session)) throw errors.unauthenticated();
    return this.database.transaction(async (db) => {
      const hash = digest(session);
      const location = await db.query<{ clinic_id: string }>(
        'SELECT clinic_id FROM clinic_sessions WHERE token_hash=$1 AND expires_at>now()',
        [hash],
      );
      const clinicId = location.rows[0]?.clinic_id;
      if (!clinicId) throw errors.unauthenticated();
      await serialize(db, clinicId, write);
      const { rows } = await db.query<Actor>(
        `SELECT c.id AS "clinicId", c.name AS "clinicName", s.id, s.name,
         r.id AS "roleId", r.name AS "roleName", r.permissions,
         coalesce(r.linked_patients_only, false) AS "linkedPatientsOnly"
         FROM clinic_sessions t JOIN clinic_staff s ON (s.clinic_id,s.id)=(t.clinic_id,t.staff_id)
         JOIN clinics c ON c.id=s.clinic_id
         LEFT JOIN clinic_roles r ON (r.clinic_id,r.id)=(s.clinic_id,s.role_id)
         WHERE c.id=$1 AND t.token_hash=$2 AND t.expires_at>now() AND s.active AND c.status='active'`,
        [clinicId, hash],
      );
      if (!rows[0]) throw errors.unauthenticated();
      return work(db, rows[0]);
    });
  }

  me(actor: Actor) {
    return {
      ...actor,
      permissions: actor.permissions ?? writePermissions,
      owner: actor.roleId === null,
    };
  }

  async logout(session: string) {
    await this.withSession(session, true, async (db) => {
      await db.query('DELETE FROM clinic_sessions WHERE token_hash=$1', [digest(session)]);
    });
  }

  async listTeam(db: PoolClient, actor: Actor) {
    requireAccess(actor, 'team', 'read');
    const roles = await db.query(
      `SELECT id, name, permissions, linked_patients_only AS "linkedPatientsOnly", version
       FROM clinic_roles WHERE clinic_id=$1 ORDER BY name`,
      [actor.clinicId],
    );
    const staff = await db.query(
      `SELECT id, name, username, role_id AS "roleId", active, (password_hash IS NULL) AS pending
       FROM clinic_staff WHERE clinic_id=$1 ORDER BY name`,
      [actor.clinicId],
    );
    return { roles: roles.rows, staff: staff.rows };
  }

  async saveRole(
    db: PoolClient,
    actor: Actor,
    input: RoleInput,
    id: string = randomUUID(),
    version?: number,
  ) {
    requireOwner(actor);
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
    await audit(db, actor, 'clinic.role.saved', 'role', id);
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

  async resetStaff(db: PoolClient, actor: Actor, staffId: string) {
    requireOwner(actor);
    const code = token();
    const { rowCount } = await db.query(
      `UPDATE clinic_staff SET password_hash=NULL,activation_hash=$3,activation_expires_at=now()+interval '24 hours'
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
      `SELECT s.id,s.name FROM clinic_staff s LEFT JOIN clinic_roles r ON (s.clinic_id,s.role_id)=(r.clinic_id,r.id)
       WHERE s.clinic_id=$1 AND s.active AND (s.role_id IS NULL OR r.permissions->>'records' IN ('read','write'))
       ORDER BY s.name`,
      [actor.clinicId],
    );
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
    return rows.map((row) => row.staff_id);
  }

  private decrypt(clinicId: string, entry: Entry) {
    return this.cipher.open(prefix(clinicId, entry.id, entry.module), entry.ciphertext);
  }

  async list(db: PoolClient, actor: Actor, module: Module, patientId?: string, before?: string) {
    requireAccess(actor, permissionKey(module), 'read');
    const { rows } = await db.query<Entry>(
      `SELECT ${entryColumns} FROM clinic_entries e WHERE clinic_id=$1 AND module=$2
       AND ($3::uuid IS NULL OR coalesce(e.patient_id,e.id)=$3)
       AND (NOT $4::boolean OR EXISTS (SELECT 1 FROM clinic_patient_links l
         WHERE l.clinic_id=e.clinic_id AND l.patient_id=coalesce(e.patient_id,e.id) AND l.staff_id=$5))
       AND (NOT $6::boolean OR e.professional_id=$5)
       AND ($7::uuid IS NULL OR (created_at,id)<(SELECT created_at,id FROM clinic_entries
         WHERE clinic_id=$1 AND module=$2 AND id=$7))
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
    if (['records', 'documents', 'patients'].includes(module)) {
      await audit(db, actor, 'clinic.entry.listed', module, patientId);
    }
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
    }: { entryId?: string; version?: number; requestId?: string } = {},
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
        return { id, version: created.version };
      }
    }
    let patientId = typeof data.patientId === 'string' ? data.patientId : null;
    let professionalId: string | null = null;
    let startsAt: string | null = null;
    let endsAt: string | null = null;
    let occupiesSlot = false;
    if (patientId) await lookup(db, clinicId, 'patients', patientId);
    if (module === 'payments') {
      const charge = await lookup(db, clinicId, 'billing', data.chargeId as string);
      patientId = charge.patient_id;
      const chargeData = this.decrypt(clinicId, charge);
      if (chargeData.status === 'cancelled') throw errors.conflict('A cobrança está cancelada.');
      const received = await this.paidAmount(db, clinicId, charge);
      if (received + Number(data.amount) > Number(chargeData.amount))
        throw errors.conflict('O recebimento supera o saldo da cobrança.');
    }
    if (module !== 'patients') await checkLink(db, actor, module, patientId);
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
    await audit(db, actor, previous ? 'clinic.entry.updated' : 'clinic.entry.created', module, id);
    return { id, version: (previous?.version ?? 0) + 1 };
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
    return stats;
  }
}
