import type { PoolClient } from 'pg';
import { z } from 'zod';
import { errors } from '../domain/errors.js';
import type { PostgresDatabase } from '../repositories/postgres/database.js';
import { ClinicCipher, digest, token } from './crypto.js';
import { id, moduleSchema, schemas, username } from './schema.js';
import { audit, prefix, requireOwner, serialize, type Actor } from './service.js';

import { clinicalHistory, consentHistory, importCare } from './import-care.js';
const original = z.strictObject({
  version: z.literal(1),
  entries: z
    .array(
      z.strictObject({
        id,
        module: moduleSchema,
        version: z.number().int().positive(),
        createdAt: z.iso.datetime({ offset: true }),
        author: username.optional(),
        data: z.unknown(),
      }),
    )
    .max(30_000),
  links: z.array(z.strictObject({ patientId: id, professional: username })).max(30_000),
});
export const transfer = z
  .discriminatedUnion('version', [
    original,
    original.extend({ version: z.literal(2), ...clinicalHistory.shape }),
    original.extend({ version: z.literal(3), ...clinicalHistory.shape, consents: consentHistory }),
  ])
  .refine(
    (data) =>
      data.version === 1 ||
      data.entries.length +
        data.summaries.length +
        data.observations.length +
        data.followUps.length +
        (data.version === 3 ? data.consents.length : 0) <=
        30000,
  );
type Grant = {
  clinic_id: string;
  owner_id: string;
  expires_at: Date;
  payload_hash: string | null;
  result: Record<string, number | { grant: number; decline: number; revoke: number }> | null;
};

// Domain-separated reference for the audit trail. Never log the bearer or its database lookup key.
const importReference = (hash: string) =>
  'import-' + digest('clinic.import.audit/' + hash).slice(0, 32);

export class ClinicImport {
  private readonly cipher: ClinicCipher;

  constructor(
    private readonly database: PostgresDatabase,
    key: string,
  ) {
    this.cipher = new ClinicCipher(key);
  }

  async issue(db: PoolClient, actor: Actor) {
    requireOwner(actor);
    const exists = await db.query('SELECT 1 FROM clinic_entries WHERE clinic_id=$1 LIMIT 1', [
      actor.clinicId,
    ]);
    if (exists.rowCount)
      throw errors.conflict('A importação exige uma clínica compartilhada vazia.');
    const code = token();
    const hash = digest(code);
    await db.query('DELETE FROM clinic_imports WHERE clinic_id=$1 AND result IS NULL', [
      actor.clinicId,
    ]);
    await db.query(
      "INSERT INTO clinic_imports (code_hash,clinic_id,owner_id,expires_at) VALUES ($1,$2,$3,now()+interval '30 minutes')",
      [hash, actor.clinicId, actor.id],
    );
    await audit(db, actor, 'clinic.import.authorized', 'clinic', importReference(hash));
    return { code };
  }

  async apply(code: string, raw: unknown) {
    if (!/^[a-f0-9]{48}$/.test(code)) throw errors.unauthenticated();
    const codeHash = digest(code);
    const reference = importReference(codeHash);
    let authorized: { clinic: string; owner: string } | undefined;
    try {
      return await this.database.transaction(async (db) => {
        const location = await db.query<{ clinic_id: string }>(
          'SELECT clinic_id FROM clinic_imports WHERE code_hash=$1',
          [codeHash],
        );
        const clinic = location.rows[0]?.clinic_id;
        if (!clinic) throw errors.unauthenticated();
        await serialize(db, clinic, true);
        const { rows } = await db.query<Grant>(
          `SELECT i.* FROM clinic_imports i JOIN clinics c ON c.id=i.clinic_id
         JOIN clinic_staff s ON (s.clinic_id,s.id)=(i.clinic_id,i.owner_id)
         WHERE i.code_hash=$1 AND c.status='active' AND s.active AND s.role_id IS NULL
         AND i.expires_at>now()`,
          [codeHash],
        );
        const grant = rows[0];
        if (!grant) throw errors.unauthenticated();
        authorized = { clinic, owner: grant.owner_id };
        const data = transfer.parse(raw);
        if (!data.entries.length)
          throw errors.badRequest('A base local não contém registros para importar.');
        const payloadHash = digest(JSON.stringify(data));
        if (grant.result) {
          if (grant.payload_hash !== payloadHash)
            throw errors.conflict('O código já foi usado para outra cópia.');
          await audit(
            db,
            { clinicId: clinic, id: grant.owner_id },
            'clinic.import.replayed',
            'clinic',
            reference,
          );
          return grant.result;
        }
        if (
          (await db.query('SELECT 1 FROM clinic_entries WHERE clinic_id=$1 LIMIT 1', [clinic]))
            .rowCount
        ) {
          throw errors.conflict('A clínica compartilhada já contém registros.');
        }
        const staff = await db.query<{ id: string; username: string; name: string }>(
          'SELECT id,username,name FROM clinic_staff WHERE clinic_id=$1',
          [clinic],
        );
        const people = new Map(staff.rows.map((person) => [person.username, person]));
        function staffMember(username: string) {
          const id = people.get(username);
          if (!id)
            throw errors.badRequest(
              'Cadastre na equipe compartilhada o usuário local ' +
                username +
                ' antes de importar.',
            );
          return id;
        }
        const staffId = (login: string) => staffMember(login).id;
        const source = new Map(data.entries.map((item) => [item.id, item]));
        if (source.size !== data.entries.length)
          throw errors.badRequest('Identificadores repetidos na cópia.');
        const modules = [
          'patients',
          'schedule',
          'records',
          'billing',
          'payments',
          'documents',
        ] as const;
        const counts = {
          links: 0,
          patients: 0,
          schedule: 0,
          records: 0,
          billing: 0,
          payments: 0,
          documents: 0,
        };
        for (const module of modules) {
          for (const item of data.entries) {
            if (item.module !== module) continue;
            // The local export uses usernames to map appointments to the newly registered staff.
            const candidate = z.record(z.string(), z.unknown()).parse(item.data);
            if (module === 'schedule')
              candidate.professionalId = staffId(username.parse(candidate.professionalId));
            const payload = schemas[module].parse(candidate) as Record<string, unknown>;
            let patientId = typeof payload.patientId === 'string' ? payload.patientId : null;
            let professionalId = null;
            let startsAt = null;
            let endsAt = null;
            let occupiesSlot = false;
            if (module === 'schedule') {
              professionalId = payload.professionalId;
              startsAt = payload.startsAt;
              endsAt = payload.endsAt;
              occupiesSlot = !['cancelled', 'no_show'].includes(payload.status as string);
            }
            if (module === 'records') {
              professionalId = staffId(username.parse(item.author));
              if (payload.amendmentOf) {
                const original = source.get(payload.amendmentOf as string);
                const originalData = original?.data as Record<string, unknown> | undefined;
                if (
                  original?.module !== 'records' ||
                  originalData?.patientId !== patientId ||
                  original.id === item.id
                ) {
                  throw errors.badRequest('Adendo sem prontuário de origem na mesma ficha.');
                }
              }
              if (payload.appointmentId) {
                const appointment = source.get(payload.appointmentId as string);
                const appointmentData = appointment?.data as Record<string, unknown> | undefined;
                if (
                  appointment?.module !== 'schedule' ||
                  appointmentData?.patientId !== patientId
                ) {
                  throw errors.badRequest('Atendimento de origem do prontuário inválido.');
                }
              }
            }
            if (module === 'payments') {
              const charge = source.get(payload.chargeId as string);
              if (charge?.module !== 'billing')
                throw errors.badRequest('Recebimento sem cobrança de origem.');
              patientId = (charge.data as { patientId: string }).patientId;
            }
            if (patientId && source.get(patientId)?.module !== 'patients')
              throw errors.badRequest('Paciente de origem inválido.');
            await db.query(
              `INSERT INTO clinic_entries (clinic_id,id,module,patient_id,professional_id,starts_at,ends_at,occupies_slot,ciphertext,created_at,version,related_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
              [
                clinic,
                item.id,
                module,
                patientId,
                professionalId,
                startsAt,
                endsAt,
                occupiesSlot,
                this.cipher.seal(prefix(clinic, item.id, module), payload),
                item.createdAt,
                item.version,
                module === 'payments' ? payload.chargeId : null,
              ],
            );
            counts[module]++;
          }
        }
        for (const link of data.links) {
          if (source.get(link.patientId)?.module !== 'patients')
            throw errors.badRequest('Vínculo sem paciente de origem.');
          const inserted = await db.query(
            'INSERT INTO clinic_patient_links VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
            [clinic, link.patientId, staffId(link.professional)],
          );
          counts.links += inserted.rowCount ?? 0;
        }
        if (data.version !== 1) {
          const patients = new Set(
            data.entries.filter((e) => e.module === 'patients').map((e) => e.id),
          );
          Object.assign(
            counts,
            await importCare(db, this.cipher, clinic, data, patients, staffMember, reference),
          );
        }
        await db.query('UPDATE clinic_imports SET payload_hash=$2,result=$3 WHERE code_hash=$1', [
          codeHash,
          payloadHash,
          counts,
        ]);
        await audit(
          db,
          { clinicId: clinic, id: grant.owner_id },
          'clinic.import.completed',
          'clinic',
          reference,
        );
        return counts;
      });
    } catch (error) {
      if (authorized)
        await this.database.query(
          `INSERT INTO audit_events (clinic_id,action,resource_type,resource_id,result,metadata)
         VALUES ($1,'clinic.import.rejected','clinic',$3,'failure',jsonb_build_object('staffId',$2::text))`,
          [authorized.clinic, authorized.owner, reference],
        );
      throw error;
    }
  }
}
