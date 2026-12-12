import type { Principal } from '../../domain/types.js';
import { AuditWriteError } from '../../domain/errors.js';
import type { DatabaseClient } from './database.js';

export type AuditResult = 'success' | 'denied' | 'failure';

export interface AuditRequest {
  principal: Pick<Principal, 'clinicId' | 'deviceId'>;
  action: string;
  requestId?: string | undefined;
  resource?: { type: string; id: string };
  status: number;
}

export interface AuditQuery {
  limit: number;
  before?: string | undefined;
  result?: AuditResult | undefined;
}

interface AuditRow {
  id: string;
  deviceId: string | null;
  action: string;
  result: AuditResult;
  requestId: string | null;
  createdAt: Date;
}

/** Contrato de gravação e consulta de metadados de auditoria filtrados pela clínica. */
export interface AuditRepository {
  record(event: AuditRequest): Promise<void>;
  list(clinicId: string, query: AuditQuery): Promise<AuditRow[]>;
  summarize(clinicId: string, since: Date): Promise<Record<AuditResult, number>>;
}

/** Grava eventos e expõe uma projeção que exclui dados internos de auditoria. */
export class PostgresAuditRepository implements AuditRepository {
  constructor(private readonly db: DatabaseClient) {}

  record(event: AuditRequest) {
    return recordAudit(this.db, event);
  }

  async list(clinicId: string, query: AuditQuery) {
    const { rows } = await this.db.query<AuditRow>(
      `SELECT id::text, device_id AS "deviceId", action, result, request_id AS "requestId",
              created_at AS "createdAt"
         FROM audit_events
        WHERE clinic_id=$1 AND ($2::bigint IS NULL OR id < $2)
          AND ($3::text IS NULL OR result=$3)
        ORDER BY id DESC LIMIT $4`,
      [clinicId, query.before ?? null, query.result ?? null, query.limit + 1],
    );
    return rows;
  }

  async summarize(clinicId: string, since: Date) {
    const { rows } = await this.db.query<{ result: AuditResult; count: string }>(
      'SELECT result,count(*) AS count FROM audit_events WHERE clinic_id=$1 AND created_at >= $2 GROUP BY result',
      [clinicId, since],
    );
    const totals = { success: 0, denied: 0, failure: 0 };
    for (const row of rows) totals[row.result] = Number(row.count);
    return totals;
  }
}

/** Grava apenas metadados e aceita a mesma conexão usada para alterar o recurso auditado. */
export async function recordAudit(
  db: { query(sql: string, values: unknown[]): Promise<unknown> },
  { principal, action, requestId, status, resource }: AuditRequest,
) {
  const result = status < 400 ? 'success' : status < 500 ? 'denied' : 'failure';
  try {
    await db.query(
      `INSERT INTO audit_events (clinic_id,device_id,action,resource_type,resource_id,result,request_id,metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7,jsonb_build_object('status',$8::int))`,
      [
        principal.clinicId,
        principal.deviceId,
        action,
        resource?.type ?? 'http_request',
        resource?.id ?? null,
        result,
        requestId ?? null,
        status,
      ],
    );
  } catch {
    throw new AuditWriteError();
  }
}
