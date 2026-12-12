import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { PostgresDatabase } from './repositories/postgres/database.js';

const database = new PostgresDatabase(z.url().parse(process.env.DATABASE_URL));
const migrationsDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../migrations');
const client = await database.pool.connect();

try {
  await client.query('SELECT pg_advisory_lock($1)', [8_614_207]);
  if (process.argv.includes('--require-empty')) {
    const existing = await client.query(
      "SELECT 1 FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') LIMIT 1",
    );
    if (existing.rows.length) throw new Error('O banco inicial precisa estar vazio.');
  }
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY,
    checksum text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);

  for (const version of (await readdir(migrationsDirectory))
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    const sql = await readFile(resolve(migrationsDirectory, version), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const existing = await client.query<{ checksum: string }>(
      'SELECT checksum FROM schema_migrations WHERE version = $1',
      [version],
    );
    if (existing.rows[0]?.checksum && existing.rows[0].checksum !== checksum)
      throw new Error(`Migration checksum mismatch: ${version}`);
    if (existing.rows.length > 0) continue;

    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [
        version,
        checksum,
      ]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
    process.stdout.write(`Applied ${version}\n`);
  }
} finally {
  await client.query('SELECT pg_advisory_unlock($1)', [8_614_207]).catch(() => undefined);
  client.release();
  await database.close();
}
