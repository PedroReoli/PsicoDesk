import { z } from 'zod';
import { PostgresDatabase } from './repositories/postgres/database.js';

const action = z.enum(['expire-payloads', 'revoke-device']).parse(process.argv[2]);
const database = new PostgresDatabase(z.url().parse(process.env.DATABASE_URL));

try {
  if (action === 'expire-payloads') {
    // Preserve metadata and idempotency while discarding expired content.
    const result = await database.query(
      "UPDATE batches SET payload = ''::bytea WHERE expires_at <= now() AND octet_length(payload) > 0",
    );
    console.log(`Cargas expiradas removidas: ${result.rowCount}`);
  } else {
    const [clinicId, deviceId] = z.tuple([z.uuid(), z.uuid()]).parse(process.argv.slice(3));
    const result = await database.query(
      "UPDATE devices SET status = 'revoked' WHERE clinic_id = $1 AND id = $2",
      [clinicId, deviceId],
    );
    if (!result.rowCount) throw new Error('Dispositivo não encontrado na clínica.');
    console.log('Dispositivo revogado.');
  }
} finally {
  await database.close();
}
