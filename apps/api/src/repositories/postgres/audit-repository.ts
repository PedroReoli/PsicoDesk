import type { Principal } from '../../domain/types.js';
import type { DatabaseClient } from './database.js';

export type AuditResult = 'success' | 'denied' | 'failure';

export interface AuditRequest {
  principal: Pick<Principal, 'clinicId' | 'deviceId'>;
  action: string;
  requestId: string;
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

export interface AuditRepository {
  record(event: AuditRequest): Promise<void>;
  list(clinicId: string, query: AuditQuery): Promise<AuditRow[]>;
  summarize(clinicId: string, since: Date): Promise<Record<AuditResult, number>>;
}

export class PostgresAuditRepository implements AuditRepository {
  constructor(private readonly db: DatabaseClient) {}

  async record({ principal, action, requestId, status }: AuditRequest) {
    const result = status < 400 ? 'success' : status < 500 ? 'denied' : 'failure';
    await this.db.query(
      `INSERT INTO audit_events (clinic_id,device_id,action,resource_type,result,request_id,metadata)
       VALUES ($1,$2,$3,'http_request',$4,$5,jsonb_build_object('status',$6::int))`,
      [principal.clinicId, principal.deviceId, action, result, requestId, status],
    );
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
