import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { PostgresDatabase } from './repositories/postgres/database.js';

// A distributed build accidentally changed only the enrollment scope check in migration 0002.
const originalEnrollmentChecksum =
  'd94a757d64a2560ac86c93b119556e99bc07314c836346ed371694f8ace25c8e';
const expandedEnrollmentChecksum =
  '361e2ba8d5d8ccdf4acd3d673a98c31e166eee06679bf8272d64661e5e9c27fc';

const [argument, ...extraArguments] = process.argv.slice(2);
const backupMode = /^--(verify|require)-backup-lock=([0-9a-f]{16})$/.exec(argument ?? '');
const requireEmpty = argument === '--require-empty';
if (extraArguments.length || (argument !== undefined && !requireEmpty && !backupMode))
  throw new Error('Argumentos inválidos para a execução de migrations.');

const database = new PostgresDatabase(z.url().parse(process.env.DATABASE_URL));
const migrationsDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../migrations');
const client = await database.pool.connect();

async function verifyBackupLock(lock: string) {
  const result = await client.query<{ same_database: boolean }>(
    "SELECT NOT pg_is_in_recovery() AND NOT pg_try_advisory_xact_lock(('x' || $1)::bit(64)::bigint) AS same_database",
    [lock],
  );
  if (!result.rows[0]?.same_database)
    throw new Error(
      'O banco de backup não corresponde ao banco de destino ou a sessão de backup foi encerrada.',
    );
}

async function applyMigrations() {
  await client.query('SELECT pg_advisory_lock($1)', [8_614_207]);
  if (backupMode) await verifyBackupLock(backupMode[2]!);
  if (requireEmpty) {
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
    const applied = existing.rows[0]?.checksum;
    const knownEnrollmentVariant =
      version === '0002_device_enrollment_and_batch_cursor.sql' &&
      checksum === originalEnrollmentChecksum &&
      applied === expandedEnrollmentChecksum;
    if (applied && applied !== checksum && !knownEnrollmentVariant)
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
}

async function grantClinicRuntime(role: string) {
  const { rows } = await client.query<{ identifier: string }>(
    'SELECT quote_ident(rolname) AS identifier FROM pg_roles WHERE rolname=$1',
    [role],
  );
  const identifier = rows[0]?.identifier;
  if (!identifier) throw new Error('O papel CLINIC_RUNTIME_ROLE não existe.');
  await client.query(`
    GRANT SELECT,INSERT,UPDATE,DELETE ON clinic_patient_access TO ${identifier};
    GRANT SELECT,INSERT ON clinic_operations,clinic_patient_messages,clinic_signed_reports TO ${identifier};
    GRANT UPDATE(withdrawn_at) ON clinic_signed_reports TO ${identifier};
    GRANT SELECT, INSERT ON clinic_research, clinic_restricted_notes, clinic_care_reports, clinic_follow_ups, clinic_observations, clinic_care_summary, clinic_consents, clinic_group_sessions, clinic_group_amendments TO ${identifier};
    GRANT SELECT ON clinics TO ${identifier};
    GRANT SELECT, INSERT, UPDATE ON clinic_roles, clinic_staff, clinic_entries TO ${identifier};
    GRANT UPDATE(last_activity_at) ON clinic_sessions TO ${identifier};
    GRANT SELECT, INSERT, DELETE ON clinic_sessions, clinic_patient_links TO ${identifier};
    GRANT SELECT, INSERT, UPDATE, DELETE ON clinic_imports TO ${identifier};
  `);
}

try {
  if (backupMode?.[1] === 'verify') {
    await verifyBackupLock(backupMode[2]!);
    process.stdout.write('Origem do backup PostgreSQL confirmada.\n');
  } else {
    await applyMigrations();
    if (process.env.CLINIC_RUNTIME_ROLE) await grantClinicRuntime(process.env.CLINIC_RUNTIME_ROLE);
  }
} finally {
  await client.query('SELECT pg_advisory_unlock($1)', [8_614_207]).catch(() => undefined);
  client.release();
  await database.close();
}
