import { privacy, type Operations } from './operations.js';
import { diagnosisGrant } from '../../clinic-web/care.js';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { id, password, schemas } from './schema.js';
import { errors } from '../domain/errors.js';
import { digest, token, hashPassword, verifyPassword, type ClinicCipher } from './crypto.js';
import type { PostgresDatabase } from '../repositories/postgres/database.js';
import { audit, requireOwner, serialize, prefix, type Actor } from './service.js';

const text = z.string().trim().min(2).max(1500);
export const manageAccess = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['issue', 'revoke', 'view']) }),
  z.strictObject({ action: z.literal('reply'), text }),
]);
export const patientLogin = z.strictObject({
  account: id,
  password,
  activation: z
    .string()
    .regex(/^[a-f0-9]{48}$/)
    .optional(),
});
export const patientAction = z.discriminatedUnion('action', [
  privacy,
  z.strictObject({ action: z.literal('acknowledge'), id }),
  z.strictObject({ action: z.literal('profileExport') }),
  z.strictObject({ action: z.literal('requests') }),
  z.strictObject({ action: z.enum(['home', 'logout']) }),
  z.strictObject({ action: z.literal('message'), text }),
  z.strictObject({ action: z.literal('confirm'), id, version: z.number().int().positive() }),
  z.strictObject({ action: z.literal('download'), id }),
  z.strictObject({
    action: z.literal('history'),
    section: z.enum(['schedule', 'billing', 'payments']),
    before: id.optional(),
  }),
]);

export class PatientPortal {
  constructor(
    private database: PostgresDatabase,
    private cipher: ClinicCipher,
    private operations: Operations,
  ) {}
  private async person(db: PoolClient, c: string, p: string) {
    const row = (
      await db.query(
        "SELECT ciphertext FROM clinic_entries WHERE clinic_id=$1 AND id=$2 AND module='patients'",
        [c, p],
      )
    ).rows[0];
    if (!row) throw errors.notFound();
    return this.cipher.open(prefix(c, p, 'patients'), row.ciphertext);
  }
  private async messages(db: PoolClient, c: string, p: string, body?: string, staff?: string) {
    if (body) {
      const mid = randomUUID();
      await db.query(
        'INSERT INTO clinic_patient_messages(clinic_id,patient_id,id,ciphertext,staff_id) VALUES($1,$2,$3,$4,$5)',
        [
          c,
          p,
          mid,
          this.cipher.seal([c, p, mid, staff ?? 'patient'].join('/'), { text: body }),
          staff ?? null,
        ],
      );
    }
    const { rows } = await db.query(
      'SELECT * FROM clinic_patient_messages WHERE clinic_id=$1 AND patient_id=$2 ORDER BY created_at DESC LIMIT 50',
      [c, p],
    );
    return rows.map((r) => ({
      at: r.created_at,
      team: !!r.staff_id,
      text: this.cipher.open([c, p, r.id, r.staff_id ?? 'patient'].join('/'), r.ciphertext).text,
    }));
  }
  async inbox(db: PoolClient, actor: Actor) {
    requireOwner(actor);
    const c = actor.clinicId;
    const { rows } = await db.query(
      `WITH last AS (
 SELECT DISTINCT ON (patient_id) patient_id,created_at,staff_id FROM clinic_patient_messages
 WHERE clinic_id=$1 ORDER BY patient_id,created_at DESC,id DESC)
 SELECT l.patient_id,l.created_at,e.ciphertext FROM last l JOIN clinic_entries e ON e.clinic_id=$1 AND e.id=l.patient_id AND e.module='patients'
 JOIN clinic_patient_access a ON a.clinic_id=$1 AND a.patient_id=l.patient_id AND a.password_hash IS NOT NULL
 WHERE l.staff_id IS NULL ORDER BY l.created_at ASC LIMIT 100`,
      [c],
    );
    await audit(
      db,
      actor,
      'clinic.portal.inbox',
      'portal',
      undefined,
      rows.map((r) => this.cipher.auditPatient(c, r.patient_id)),
    );
    return {
      items: rows.map((r) => ({
        id: r.patient_id,
        at: r.created_at,
        name: this.cipher.open(prefix(c, r.patient_id, 'patients'), r.ciphertext).name,
      })),
    };
  }
  async manage(db: PoolClient, actor: Actor, p: string, input: z.infer<typeof manageAccess>) {
    requireOwner(actor);
    const c = actor.clinicId;
    const person = await this.person(db, c, p);
    await audit(db, actor, 'clinic.portal.' + input.action, 'patients', p, [
      this.cipher.auditPatient(c, p),
    ]);
    if (input.action === 'issue' || input.action === 'revoke') {
      await db.query('DELETE FROM clinic_patient_access WHERE clinic_id=$1 AND patient_id=$2', [
        c,
        p,
      ]);
      if (input.action === 'revoke') return { active: false };
      if (person.status !== 'active') throw errors.conflict('Cadastro inativo.');
      const account = randomUUID(),
        activation = token();
      await db.query(
        "INSERT INTO clinic_patient_access(clinic_id,patient_id,account,activation_hash,activation_until) VALUES($1,$2,$3,$4,now()+interval '24 hours')",
        [c, p, account, digest(activation)],
      );
      return { account, activation };
    }
    const account = (
      await db.query(
        'SELECT account,password_hash IS NOT NULL AS active,activation_until FROM clinic_patient_access WHERE clinic_id=$1 AND patient_id=$2',
        [c, p],
      )
    ).rows[0];
    if (input.action === 'reply' && !account?.active)
      throw errors.conflict('Conta sem acesso ativo.');
    return {
      ...account,
      messages: await this.messages(
        db,
        c,
        p,
        input.action === 'reply' ? input.text : undefined,
        actor.id,
      ),
    };
  }
  async login(input: z.infer<typeof patientLogin>) {
    const a = (
      await this.database.query('SELECT * FROM clinic_patient_access WHERE account=$1', [
        input.account,
      ])
    ).rows[0];
    const passwordHash = input.activation ? await hashPassword(input.password) : a?.password_hash;
    const valid = input.activation
      ? digest(input.activation) === a?.activation_hash
      : await verifyPassword(input.password, passwordHash);
    if (!valid || !a) throw errors.unauthenticated();
    return this.database.transaction(async (db) => {
      const c = a.clinic_id,
        p = a.patient_id;
      await serialize(db, c, true);
      const session = token();
      if ((await this.person(db, c, p)).status !== 'active') throw errors.unauthenticated();
      const changed = await db.query(
        `UPDATE clinic_patient_access SET session_hash=$2,session_until=now()+interval '20 minutes',password_hash=$3,activation_hash=NULL,activation_until=NULL
 WHERE account=$1 AND EXISTS(SELECT 1 FROM clinics WHERE id=$4 AND status='active')
 AND (($5::text IS NULL AND password_hash=$3) OR (activation_hash=$5 AND activation_until>clock_timestamp() AND password_hash IS NULL))`,
        [
          input.account,
          digest(session),
          passwordHash,
          c,
          input.activation ? digest(input.activation) : null,
        ],
      );
      if (!changed.rowCount) throw errors.unauthenticated();
      await this.event(db, c, p, input.activation ? 'activated' : 'login');
      return { session };
    });
  }
  private async event(db: PoolClient, c: string, p: string, action: string, resource?: string) {
    await db.query(
      "INSERT INTO audit_events(clinic_id,action,resource_type,resource_id,result,metadata) VALUES($1,$2,'portal',$3,'success',$4)",
      [
        c,
        'clinic.portal.' + action,
        resource ?? null,
        { source: 'patient', patientKeys: [this.cipher.auditPatient(c, p)] },
      ],
    );
  }
  async run(session: string, input: z.infer<typeof patientAction>) {
    if (!/^[a-f0-9]{48}$/.test(session)) throw errors.unauthenticated();
    return this.database.transaction(async (db) => {
      const key = digest(session);
      const c = (
        await db.query('SELECT clinic_id FROM clinic_patient_access WHERE session_hash=$1', [key])
      ).rows[0]?.clinic_id;
      if (!c) throw errors.unauthenticated();
      await serialize(db, c, true);
      const a = (
        await db.query(
          "SELECT patient_id,name FROM clinic_patient_access a JOIN clinics ON clinics.id=a.clinic_id WHERE session_hash=$1 AND clinic_id=$2 AND status='active' AND session_until>clock_timestamp()",
          [key, c],
        )
      ).rows[0];
      if (!a) throw errors.unauthenticated();
      const p = a.patient_id;
      const person = await this.person(db, c, p);
      if (person.status !== 'active') throw errors.unauthenticated();
      await this.event(
        db,
        c,
        p,
        input.action === 'history' ? 'history.' + input.section : input.action,
        'id' in input ? input.id : undefined,
      );
      if (input.action === 'profileExport') {
        const { name, socialName, birthDate, phone, email, reminderChannel } = person;
        return {
          generatedAt: new Date().toISOString(),
          clinic: a.name,
          profile: { name, socialName, birthDate, phone, email, reminderChannel },
        };
      }
      if (input.action === 'acknowledge') return this.operations.personal(db, c, p, input);
      if (input.action === 'privacy' || input.action === 'requests')
        return this.operations.personal(db, c, p, input.action === 'privacy' ? input : undefined);
      if (input.action === 'logout') {
        await db.query(
          'UPDATE clinic_patient_access SET session_hash=NULL,session_until=NULL WHERE session_hash=$1',
          [key],
        );
        return { ok: true };
      }
      if (input.action === 'message')
        return { messages: await this.messages(db, c, p, input.text) };
      if (input.action === 'confirm') {
        const r = (
          await db.query(
            "SELECT ciphertext FROM clinic_entries WHERE clinic_id=$1 AND patient_id=$2 AND module='schedule' AND id=$3 AND version=$4 AND starts_at>now() AND occupies_slot",
            [c, p, input.id, input.version],
          )
        ).rows[0];
        if (!r) throw errors.conflict('Horário indisponível. Atualize a agenda.');
        const ctx = prefix(c, input.id, 'schedule');
        const data = schemas.schedule.parse(this.cipher.open(ctx, r.ciphertext));
        if (data.status !== 'scheduled' || data.patientId !== p)
          throw errors.conflict('Horário indisponível.');
        await db.query(
          'UPDATE clinic_entries SET version=version+1,ciphertext=$3 WHERE clinic_id=$1 AND id=$2',
          [c, input.id, this.cipher.seal(ctx, { ...data, status: 'confirmed' })],
        );
        return { ok: true };
      }
      if (input.action === 'history') {
        const { rows } = await db.query(
          `SELECT e.id,e.version,e.ciphertext,s.name FROM clinic_entries e LEFT JOIN clinic_staff s ON (s.clinic_id,s.id)=(e.clinic_id,e.professional_id)
 WHERE e.clinic_id=$1 AND e.patient_id=$2 AND e.module=$3 AND ($4::uuid IS NULL OR (e.created_at,e.id)<(SELECT created_at,id FROM clinic_entries WHERE clinic_id=$1 AND patient_id=$2 AND module=$3 AND id=$4))
 ORDER BY e.created_at DESC,e.id DESC LIMIT 51`,
          [c, p, input.section, input.before ?? null],
        );
        const items = [];
        for (const r of rows.slice(0, 50)) {
          const d = this.cipher.open(prefix(c, r.id, input.section), r.ciphertext);
          if (input.section === 'schedule')
            items.push({
              id: r.id,
              version: r.version,
              professional: r.name,
              startsAt: d.startsAt,
              endsAt: d.endsAt,
              status: d.status,
            });
          else if (input.section === 'payments')
            items.push({ amount: d.amount, paidAt: d.paidAt, method: d.method });
          else {
            const payments = await db.query(
              "SELECT id,ciphertext FROM clinic_entries WHERE clinic_id=$1 AND related_id=$2 AND module='payments'",
              [c, r.id],
            );
            const paid = payments.rows.reduce(
              (n, x) =>
                n + Number(this.cipher.open(prefix(c, x.id, 'payments'), x.ciphertext).amount),
              0,
            );
            items.push({ amount: d.amount, dueDate: d.dueDate, status: d.status, paid });
          }
        }
        return { items, next: rows.length > 50 ? rows[49].id : null };
      }
      const reports = await db.query(
        `SELECT r.report_id,r.created_at,CASE WHEN $3::uuid IS NOT NULL THEN r.ciphertext END AS payload FROM clinic_signed_reports r
 WHERE r.clinic_id=$1 AND r.patient_id=$2 AND r.withdrawn_at IS NULL AND ($3::uuid IS NULL OR r.report_id=$3)
 AND NOT EXISTS(SELECT 1 FROM clinic_care_reports n WHERE n.clinic_id=$1 AND n.patient_id=$2 AND n.previous_id=r.report_id)
 ORDER BY r.created_at DESC`,
        [c, p, input.action === 'download' ? input.id : null],
      );
      if (input.action === 'download') {
        if (!reports.rowCount) throw errors.notFound();
        const signed = this.cipher.open(
          [c, p, 'signed', input.id].join('/'),
          reports.rows[0].payload,
        );
        const doc = JSON.parse(String(signed.document));
        if (doc.draft.medical?.diagnosis) {
          const result = await db.query(
            'SELECT id,ciphertext FROM clinic_consents WHERE clinic_id=$1 AND patient_id=$2 ORDER BY created_at DESC,id DESC',
            [c, p],
          );
          const decisions = result.rows.map((row) => ({
            ...this.cipher.open([c, 'consent', p, row.id].join('/'), row.ciphertext),
            id: row.id,
          }));
          if (
            diagnosisGrant(decisions, doc.draft.recipient, doc.draft.purpose)?.id !==
            doc.draft.medical.diagnosis.consentId
          )
            throw errors.forbidden();
        }
        return signed;
      }
      const next = (
        await db.query(
          "SELECT starts_at FROM clinic_entries WHERE clinic_id=$1 AND patient_id=$2 AND module='schedule' AND starts_at>now() AND occupies_slot ORDER BY starts_at LIMIT 1",
          [c, p],
        )
      ).rows[0];
      return {
        clinic: a.name,
        name: person.socialName || person.name,
        phone: person.phone,
        email: person.email,
        next: next?.starts_at,
        reports: reports.rows.map((r) => ({ id: r.report_id, at: r.created_at })),
        messages: await this.messages(db, c, p),
      };
    });
  }
}
