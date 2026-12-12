import { Pool, type PoolClient, type QueryResultRow } from 'pg';

export interface DatabaseClient {
  query<T = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

/** Gerencia o pool PostgreSQL. A transação libera a conexão após commit ou rollback. */
export class PostgresDatabase implements DatabaseClient {
  readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 10_000,
      application_name: 'psicodesk-api',
    });
  }

  async query<T = QueryResultRow>(
    text: string,
    values: readonly unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number | null }> {
    const result = await this.pool.query(text, [...values]);
    return { rows: result.rows as T[], rowCount: result.rowCount };
  }

  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
