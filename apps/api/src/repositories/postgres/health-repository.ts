import type { HealthRepository } from '../contracts.js';
import type { DatabaseClient } from './database.js';

export class PostgresHealthRepository implements HealthRepository {
  constructor(private readonly database: DatabaseClient) {}

  async ping(): Promise<boolean> {
    const result = await this.database.query<{ healthy: boolean }>(`
      SELECT to_regclass('batches') IS NOT NULL
        AND to_regclass('device_enrollments') IS NOT NULL AS healthy
    `);
    return result.rows[0]?.healthy === true;
  }
}
