import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { PoolClient } from 'pg';
import type { ClinicCipher } from './crypto.js';
import { audit, requireOwner, type Actor } from './service.js';
import { errors } from '../domain/errors.js';
import { id } from './schema.js';

export const categories = z.enum([
  'notice',
  'retention',
  'sharing',
  'guardian',
  'contract',
  'shift',
  'privacy',
  'incident',
  'policy',
  'unit',
  'room',
  'service',
  'supplier',
  'insurance',
  'stock',
  'package',
  'expense',
  'commission',
  'wait',
  'arrival',
  'leave',
  'booking',
]);
const line = z.string().trim().min(2).max(180);
const comment = z.string().trim().min(2).max(2000);
export const privacy = z.strictObject({
  action: z.literal('privacy'),
  type: z.enum(['access', 'correct', 'delete', 'export', 'sharing', 'withdraw']),
  detail: comment,
});
const range = { starts: z.iso.datetime(), ends: z.iso.datetime() };
const amount = z.number().int().positive().max(2_000_000_000);
const quantity = z.number().int().positive().max(1000000);
const base = { title: line, detail: comment };
const item = z.discriminatedUnion('category', [
  z.strictObject({ category: z.enum(['unit', 'supplier', 'insurance', 'room']), ...base }),
  z.strictObject({
    category: z.literal('service'),
    ...base,
    amount,
    minutes: z.number().int().min(1).max(1440),
  }),
  z.strictObject({
    category: z.literal('retention'),
    ...base,
    due: z.iso.date(),
    responsible: line,
  }),
  z.strictObject({
    category: z.literal('sharing'),
    ...base,
    patientId: id,
    responsible: line,
    due: z.iso.date(),
  }),
  z.strictObject({ category: z.literal('guardian'), ...base, patientId: id, contact: line }),
  z.strictObject({
    category: z.literal('contract'),
    ...base,
    responsible: line,
    due: z.iso.date(),
  }),
  z.strictObject({ category: z.literal('shift'), ...base, responsible: line, ...range }),
  z.strictObject({ category: z.literal('policy'), ...base, contact: line }),
  z.strictObject({
    category: z.literal('incident'),
    ...base,
    due: z.iso.date(),
    responsible: line,
  }),
  z.strictObject({
    category: z.literal('expense'),
    ...base,
    due: z.iso.date(),
    amount,
    center: line,
  }),
  z.strictObject({
    category: z.literal('commission'),
    ...base,
    due: z.iso.date(),
    amount,
    responsible: line,
  }),
  z.strictObject({ category: z.literal('package'), ...base, quantity, patientId: id, amount }),
  z.strictObject({
    category: z.literal('stock'),
    ...base,
    quantity,
    minimum: z.number().int().nonnegative(),
    batch: line,
    due: z.iso.date(),
  }),
  z.strictObject({ category: z.literal('wait'), ...base, patientId: id, due: z.iso.date() }),
  z.strictObject({ category: z.literal('arrival'), ...base, patientId: id }),
  z.strictObject({ category: z.literal('leave'), ...base, responsible: line, ...range }),
  z.strictObject({ category: z.literal('booking'), ...base, roomId: id, ...range }),
]);
export const operation = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), item }),
  z.strictObject({
    action: z.literal('update'),
    id,
    version: quantity,
    decision: z.enum(['start', 'complete', 'cancel', 'consume', 'restock']),
    detail: comment,
    quantity: quantity.optional(),
  }),
  z.strictObject({ action: z.literal('revoke'), id }),
]);
export const query = z.strictObject({ category: categories.optional(), history: id.optional() });
type Data = Record<string, unknown> & { state: string };
type Row = {
  id: string;
  version: number;
  category: string;
  patient_id: string | null;
  staff_id: string | null;
  created_at: Date;
  ciphertext: Buffer;
};
const context = (c: string, r: Pick<Row, 'id' | 'version' | 'category' | 'patient_id'>) =>
  [c, 'ops', r.category, r.patient_id ?? '-', r.id, r.version].join('/');
function reception(actor: Actor, write = false) {
  const access = actor.permissions?.reception;
  if (
    actor.roleId !== null &&
    (!actor.permissions?.patients ||
      actor.permissions.patients === 'none' ||
      (access !== 'write' && (write || access !== 'read')))
  )
    throw errors.forbidden();
}
export class Operations {
  constructor(private cipher: ClinicCipher) {}
  private async append(
    db: PoolClient,
    c: string,
    category: string,
    data: Data,
    patient: string | null,
    staff: string | null,
    previous?: Row,
  ) {
    const key = previous?.id ?? randomUUID(),
      version = (previous?.version ?? 0) + 1;
    await db.query(
      'INSERT INTO clinic_operations(clinic_id,id,version,category,patient_id,staff_id,ciphertext) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [
        c,
        key,
        version,
        category,
        patient,
        staff,
        this.cipher.seal(context(c, { id: key, version, category, patient_id: patient }), data),
      ],
    );
    if (staff)
      await audit(
        db,
        { clinicId: c, id: staff },
        'clinic.operations.' + category + (previous ? '.changed' : '.created'),
        'operations',
        key,
        patient ? [this.cipher.auditPatient(c, patient)] : undefined,
      );
    return { id: key, version };
  }
  private read(c: string, r: Row) {
    return this.cipher.open(context(c, r), r.ciphertext) as Data;
  }
  async personal(
    db: PoolClient,
    c: string,
    p: string,
    input?: z.infer<typeof privacy> | { action: 'acknowledge'; id: string },
  ) {
    if (input?.action === 'acknowledge') {
      const current = await this.personalPolicy(db, c, p);
      if (current?.id !== input.id) throw errors.conflict('O aviso mudou. Atualize a página.');
      if (current.seen) return { ok: true };
      await this.append(db, c, 'notice', { policyId: input.id, state: 'complete' }, p, null);
      return { ok: true };
    }
    if (input)
      return this.append(
        db,
        c,
        'privacy',
        {
          title: input.type,
          detail: input.detail,
          state: 'open',
          opened: new Date().toISOString(),
        },
        p,
        null,
      );
    const { rows } = await db.query<Row>(
      `SELECT DISTINCT ON (id) * FROM clinic_operations WHERE clinic_id=$1 AND category='privacy' AND patient_id=$2 ORDER BY id,version DESC`,
      [c, p],
    );
    return {
      policy: await this.personalPolicy(db, c, p),
      requests: rows.map((r) => ({ id: r.id, at: r.created_at, ...this.read(c, r) })),
    };
  }
  private async personalPolicy(db: PoolClient, c: string, p: string) {
    const policies = await db.query<Row>(
      "SELECT DISTINCT ON (id) * FROM clinic_operations WHERE clinic_id=$1 AND category='policy' ORDER BY id,version DESC",
      [c],
    );
    const latest = policies.rows
      .filter((r) => this.read(c, r).state === 'open')
      .sort((a, b) => +b.created_at - +a.created_at)[0];
    if (!latest) return null;
    const receipts = await db.query<Row>(
      "SELECT * FROM clinic_operations WHERE clinic_id=$1 AND patient_id=$2 AND category='notice'",
      [c, p],
    );
    const seen = receipts.rows.find((r) => this.read(c, r).policyId === latest.id);
    return { ...this.read(c, latest), id: latest.id, seen: seen?.created_at ?? null };
  }
  async list(db: PoolClient, actor: Actor, q: z.infer<typeof query>, hash: string) {
    reception(actor);
    const c = actor.clinicId;
    const { rows } = await db.query<Row>(
      `SELECT DISTINCT ON(id,CASE WHEN $3::uuid IS NULL THEN 0 ELSE version END) * FROM clinic_operations WHERE clinic_id=$1 AND ($2::text IS NULL OR category=$2) AND ($3::uuid IS NULL OR id=$3)
 AND ($4::boolean OR (category IN ('arrival','wait') AND (NOT $5::boolean OR patient_id IN (SELECT patient_id FROM clinic_patient_links WHERE clinic_id=$1 AND staff_id=$6)))) ORDER BY id,CASE WHEN $3::uuid IS NULL THEN 0 ELSE version END,version DESC`,
      [
        c,
        q.category ?? null,
        q.history ?? null,
        actor.roleId === null,
        actor.linkedPatientsOnly,
        actor.id,
      ],
    );
    const items = rows
      .map((r) => ({
        id: r.id,
        version: r.version,
        category: r.category,
        patientId: r.patient_id,
        staffId: r.staff_id,
        at: r.created_at,
        ...this.read(c, r),
      }))
      .sort((a, b) => +b.at - +a.at);
    const sessions =
      actor.roleId !== null
        ? []
        : (
            await db.query(
              `SELECT t.public_id AS id,s.name,t.token_hash=$2 AS current,t.last_activity_at AS "last",t.expires_at AS expires,s.mfa_active IS NOT NULL AS mfa FROM clinic_sessions t JOIN clinic_staff s ON s.clinic_id=t.clinic_id AND s.id=t.staff_id WHERE t.clinic_id=$1 AND t.expires_at>now() AND t.last_activity_at>now()-interval '15 minutes' ORDER BY t.last_activity_at DESC`,
              [c, hash],
            )
          ).rows;
    await audit(db, actor, 'clinic.operations.view', 'operations', q.history, [
      ...new Set(
        rows.flatMap((r) => (r.patient_id ? [this.cipher.auditPatient(c, r.patient_id)] : [])),
      ),
    ]);
    return { items, sessions };
  }
  async save(db: PoolClient, actor: Actor, input: z.infer<typeof operation>, hash: string) {
    reception(actor, true);
    const c = actor.clinicId;
    const guard = async (category: string, p: string | null) => {
      if (actor.roleId === null) return;
      if (!['wait', 'arrival'].includes(category) || !p) throw errors.forbidden();
      if (
        actor.linkedPatientsOnly &&
        !(
          await db.query(
            'SELECT 1 FROM clinic_patient_links WHERE clinic_id=$1 AND patient_id=$2 AND staff_id=$3',
            [c, p, actor.id],
          )
        ).rowCount
      )
        throw errors.forbidden();
    };
    if (input.action === 'revoke') {
      requireOwner(actor);
      const result = await db.query(
        'DELETE FROM clinic_sessions WHERE clinic_id=$1 AND public_id=$2 AND token_hash<>$3',
        [c, input.id, hash],
      );
      if (!result.rowCount) throw errors.notFound();
      await audit(db, actor, 'clinic.session.revoked', 'session', input.id);
      return { id: input.id };
    }
    if (input.action === 'create') {
      const d = input.item;
      const p = 'patientId' in d ? d.patientId : null;
      await guard(d.category, p);
      if (
        p &&
        !(
          await db.query(
            "SELECT 1 FROM clinic_entries WHERE clinic_id=$1 AND id=$2 AND module='patients'",
            [c, p],
          )
        ).rowCount
      )
        throw errors.notFound();
      if ('starts' in d && Date.parse(d.ends) <= Date.parse(d.starts))
        throw errors.badRequest('Confira o intervalo.');
      if (d.category === 'booking') {
        const { rows } = await db.query<Row>(
          "SELECT DISTINCT ON(id) * FROM clinic_operations WHERE clinic_id=$1 AND category IN ('room','booking') ORDER BY id,version DESC",
          [c],
        );
        if (
          !rows.some(
            (r) => r.category === 'room' && r.id === d.roomId && this.read(c, r).state === 'open',
          )
        )
          throw errors.notFound();
        if (
          rows.some((r) => {
            const x = this.read(c, r);
            return (
              x.roomId === d.roomId &&
              x.state === 'open' &&
              Date.parse(String(x.starts)) < Date.parse(d.ends) &&
              Date.parse(String(x.ends)) > Date.parse(d.starts)
            );
          })
        )
          throw errors.conflict('Sala já reservada nesse horário.');
      }
      return this.append(
        db,
        c,
        d.category,
        { ...d, state: 'open', opened: new Date().toISOString() },
        p,
        actor.id,
      );
    }
    const r = (
      await db.query<Row>(
        'SELECT * FROM clinic_operations WHERE clinic_id=$1 AND id=$2 ORDER BY version DESC LIMIT 1',
        [c, input.id],
      )
    ).rows[0];
    if (!r) throw errors.notFound();
    await guard(r.category, r.patient_id);
    const data = this.read(c, r);
    if (r.version !== input.version || !['open', 'start'].includes(data.state))
      throw errors.conflict('Atualize a tela antes de continuar.');
    const decision = input.decision;
    if (decision === 'consume' || decision === 'restock') {
      if (
        !input.quantity ||
        !(r.category === 'stock' || (r.category === 'package' && decision === 'consume'))
      )
        throw errors.badRequest('Movimento inválido.');
      const balance = Number(data.quantity) + (decision === 'consume' ? -1 : 1) * input.quantity;
      if (balance < 0 || balance > 1000000)
        throw errors.conflict('Quantidade fora do saldo permitido.');
      data.quantity = balance;
    } else {
      if (
        decision === 'start' &&
        (!['privacy', 'incident', 'wait', 'arrival'].includes(r.category) || data.state !== 'open')
      )
        throw errors.conflict('Etapa inválida.');
      data.state = decision;
    }
    return this.append(
      db,
      c,
      r.category,
      { ...data, response: input.detail, decision, units: input.quantity },
      r.patient_id,
      actor.id,
      r,
    );
  }
}
