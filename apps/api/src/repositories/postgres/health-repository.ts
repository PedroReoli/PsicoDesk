import type { HealthRepository } from '../contracts.js';
import type { DatabaseClient } from './database.js';

/** Verifica se o PostgreSQL responde e se o schema usado pela API está disponível. */
export class PostgresHealthRepository implements HealthRepository {
  constructor(private readonly database: DatabaseClient) {}

  async ping(): Promise<boolean> {
    const result = await this.database.query<{ healthy: boolean }>(`
      SELECT to_regclass('batches') IS NOT NULL
        AND to_regclass('device_enrollments') IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM pg_attribute
           WHERE attrelid = to_regclass('audit_events')
             AND attname = 'request_id' AND attnum > 0 AND NOT attisdropped
        ) AS healthy
    `);
    return result.rows[0]?.healthy === true;
  }
}
