import { randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { ClinicCipher, digest, verifyPassword } from './crypto.js';
import { matchStep, newSecret } from './totp.js';
import { errors } from '../domain/errors.js';

type Account = { clinicId: string; id: string };
type Active = { secret: string; last: number; recovery: string[] };
type Pending = { secret: string; session: string; expires: number };
type State = {
  password_hash: string;
  mfa_active: Buffer | null;
  mfa_pending: Buffer | null;
  locked: boolean;
};
type Audit = (db: PoolClient, actor: Account, action: string, resource: string) => Promise<void>;
type Outcome =
  { denied: true } | { secret: string } | { recoveryCodes: string[] } | { disabled: true };

export class ClinicMfa {
  constructor(
    private cipher: ClinicCipher,
    private audit: Audit,
  ) {}
  private context(a: Account, kind: string) {
    return [a.clinicId, 'mfa', a.id, kind].join('/');
  }
  private async state(db: PoolClient, a: Account) {
    const { rows } = await db.query<State>(
      `SELECT password_hash,mfa_active,mfa_pending,
   coalesce(mfa_locked_until>clock_timestamp(),false) AS locked FROM clinic_staff
   WHERE clinic_id=$1 AND id=$2 AND active FOR UPDATE`,
      [a.clinicId, a.id],
    );
    if (!rows[0]) throw errors.unauthenticated();
    return rows[0];
  }
  private async deny(db: PoolClient, a: Account, locked: boolean): Promise<{ denied: true }> {
    if (!locked)
      await db.query(
        `UPDATE clinic_staff SET
    mfa_locked_until=CASE WHEN mfa_failures>=4 THEN clock_timestamp()+interval '5 minutes' ELSE NULL END,
    mfa_failures=CASE WHEN mfa_failures>=4 THEN 0 ELSE mfa_failures+1 END
    WHERE clinic_id=$1 AND id=$2`,
        [a.clinicId, a.id],
      );
    await db.query(
      `INSERT INTO audit_events(clinic_id,action,resource_type,result,metadata)
    VALUES($1,$2,'session','denied',jsonb_build_object('staffId',$3::text))`,
      [a.clinicId, locked ? 'clinic.mfa.throttled' : 'clinic.mfa.denied', a.id],
    );
    return { denied: true };
  }
  private async clearSessions(db: PoolClient, a: Account, keep?: string) {
    await db.query(
      'DELETE FROM clinic_sessions WHERE clinic_id=$1 AND staff_id=$2 AND token_hash IS DISTINCT FROM $3',
      [a.clinicId, a.id, keep ? digest(keep) : null],
    );
    await db.query(
      'DELETE FROM clinic_imports WHERE clinic_id=$1 AND owner_id=$2 AND result IS NULL',
      [a.clinicId, a.id],
    );
  }
  private async store(db: PoolClient, a: Account, active: Active | null) {
    await db.query(
      `UPDATE clinic_staff SET mfa_active=$3,mfa_pending=NULL,mfa_failures=0,mfa_locked_until=NULL
    WHERE clinic_id=$1 AND id=$2`,
      [a.clinicId, a.id, active ? this.cipher.seal(this.context(a, 'active'), active) : null],
    );
  }
  // The caller holds the clinic write lock. Return denials so counters and audit commit before the HTTP error.
  private async consume(db: PoolClient, a: Account, state: State, code?: string, keep?: string) {
    if (!state.mfa_active) return true;
    const active = this.cipher.open(this.context(a, 'active'), state.mfa_active) as Active;
    const step = matchStep(active.secret, code ?? '', active.last);
    if (step !== null) {
      active.last = step;
      await db.query(
        'UPDATE clinic_staff SET mfa_active=$3,mfa_failures=0,mfa_locked_until=NULL WHERE clinic_id=$1 AND id=$2',
        [a.clinicId, a.id, this.cipher.seal(this.context(a, 'active'), active)],
      );
      await this.audit(db, a, 'clinic.mfa.verified', 'session');
      return true;
    }
    if (!code || code.length !== 32) return false;
    const index = active.recovery.indexOf(digest(code));
    if (index < 0) return false;
    active.recovery.splice(index, 1);
    await this.store(db, a, active);
    await this.clearSessions(db, a, keep);
    await this.audit(db, a, 'clinic.mfa.recovered', 'session');
    return true;
  }
  async login(db: PoolClient, a: Account, code?: string) {
    const state = await this.state(db, a);
    if (!state.mfa_active) return true;
    if (state.locked || !(await this.consume(db, a, state, code))) {
      await this.deny(db, a, state.locked);
      return false;
    }
    return true;
  }
  async begin(
    db: PoolClient,
    a: Account,
    session: string,
    input: { password: string; factor?: string | undefined },
    disable: boolean,
  ): Promise<Outcome> {
    const state = await this.state(db, a);
    if (
      state.locked ||
      !(await verifyPassword(input.password, state.password_hash)) ||
      !(await this.consume(db, a, state, input.factor, session))
    )
      return this.deny(db, a, state.locked);
    if (disable) {
      if (!state.mfa_active) throw errors.badRequest('Verificação já desativada.');
      await this.store(db, a, null);
      await this.clearSessions(db, a);
      await this.audit(db, a, 'clinic.mfa.disabled', 'session');
      return { disabled: true };
    }
    const secret = newSecret();
    const pending: Pending = { secret, session: digest(session), expires: Date.now() + 600000 };
    await db.query('UPDATE clinic_staff SET mfa_pending=$3 WHERE clinic_id=$1 AND id=$2', [
      a.clinicId,
      a.id,
      this.cipher.seal(this.context(a, 'pending'), pending),
    ]);
    await this.audit(db, a, 'clinic.mfa.started', 'session');
    return { secret };
  }
  async confirm(db: PoolClient, a: Account, session: string, code: string): Promise<Outcome> {
    const state = await this.state(db, a);
    if (state.locked || !state.mfa_pending) return this.deny(db, a, state.locked);
    const pending = this.cipher.open(this.context(a, 'pending'), state.mfa_pending) as Pending;
    const last = matchStep(pending.secret, code, -1);
    if (last === null || pending.expires <= Date.now() || pending.session !== digest(session))
      return this.deny(db, a, false);
    const recoveryCodes = Array.from({ length: 8 }, () => randomBytes(16).toString('hex'));
    await this.store(db, a, { secret: pending.secret, last, recovery: recoveryCodes.map(digest) });
    await this.clearSessions(db, a);
    await this.audit(
      db,
      a,
      state.mfa_active ? 'clinic.mfa.rotated' : 'clinic.mfa.enabled',
      'session',
    );
    return { recoveryCodes };
  }
}
