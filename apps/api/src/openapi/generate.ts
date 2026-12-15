import { randomBytes } from 'node:crypto';
import { ClinicService } from '../clinic/service.js';
import { ClinicImport } from '../clinic/import.js';
import { PostgresDatabase } from '../repositories/postgres/database.js';
import { buildDeterministicTestApp } from '../testing/test-app.js';

// Register the actual optional portal routes without listening, signing in or querying a database.
export async function generateDocument() {
  const database = new PostgresDatabase('postgres://localhost:1/unused');
  const key = randomBytes(32).toString('hex');
  try {
    const { app } = await buildDeterministicTestApp({
      clinic: {
        service: new ClinicService(database, key),
        importer: new ClinicImport(database, key),
      },
    });
    try {
      const reply = await app.inject('/documentation/json');
      if (reply.statusCode !== 200 || database.pool.totalCount !== 0)
        throw new Error('Falha ao gerar contrato local.');
      return reply.json();
    } finally {
      await app.close();
    }
  } finally {
    await database.close();
  }
}
