import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { PostgresDatabase } from './repositories/postgres/database.js';

const action = z
  .enum(['expire-payloads', 'revoke-device', 'provision-auditor'])
  .parse(process.argv[2]);
const database = new PostgresDatabase(z.url().parse(process.env.DATABASE_URL));

try {
  switch (action) {
    case 'expire-payloads': {
      // Preserve metadata and idempotency while discarding expired content.
      const result = await database.query<{ removed: string }>(
        `WITH expired AS (
           UPDATE batches SET payload = ''::bytea
            WHERE expires_at <= now() AND octet_length(payload) > 0
           RETURNING clinic_id
         ), logged AS (
           INSERT INTO audit_events (clinic_id,action,resource_type,result,metadata)
           SELECT clinic_id,'batch.payloads_expired','batch','success',jsonb_build_object('count',count(*))
             FROM expired GROUP BY clinic_id
           RETURNING metadata
         )
         SELECT coalesce(sum((metadata->>'count')::bigint),0)::text AS removed FROM logged`,
      );
      console.log(`Cargas expiradas removidas: ${result.rows[0]?.removed}`);
      break;
    }
    case 'revoke-device': {
      const [clinicId, deviceId] = z.tuple([z.uuid(), z.uuid()]).parse(process.argv.slice(3));
      await database.transaction(async (client) => {
        const result = await client.query(
          "UPDATE devices SET status = 'revoked' WHERE clinic_id = $1 AND id = $2 AND status <> 'revoked'",
          [clinicId, deviceId],
        );
        if (result.rowCount === 0) {
          const existing = await client.query(
            'SELECT 1 FROM devices WHERE clinic_id=$1 AND id=$2',
            [clinicId, deviceId],
          );
          if (existing.rowCount === 0) throw new Error('Dispositivo não encontrado na clínica.');
          return;
        }
        await client.query(
          "INSERT INTO audit_events (clinic_id,action,resource_type,resource_id,result) VALUES ($1,'device.revoked','device',$2,'success')",
          [clinicId, deviceId],
        );
      });
      console.log('Dispositivo revogado.');
      break;
    }
    case 'provision-auditor': {
      const [clinicId, deviceId, name] = z
        .tuple([z.uuid(), z.uuid(), z.string().trim().min(2).max(120)])
        .parse(process.argv.slice(3));
      const secret = z.string().min(32).max(512).parse(process.env.AUDITOR_DEVICE_SECRET);
      const pepper = z.string().min(32).parse(process.env.DEVICE_SECRET_PEPPER);
      const secretHash = createHmac('sha256', pepper).update(secret, 'utf8').digest('hex');
      await database.transaction(async (client) => {
        const result = await client.query(
          `INSERT INTO devices (clinic_id,id,name,secret_hash,scopes,status)
           SELECT id,$2,$3,$4,ARRAY['audit:read']::text[],'active' FROM clinics
            WHERE id=$1 AND status='active' ON CONFLICT (clinic_id,id) DO NOTHING`,
          [clinicId, deviceId, name, secretHash],
        );
        if (result.rowCount !== 1) throw new Error('Use uma identidade nova em uma clínica ativa.');
        await client.query(
          "INSERT INTO audit_events (clinic_id,action,resource_type,resource_id,result) VALUES ($1,'audit.device_provisioned','device',$2,'success')",
          [clinicId, deviceId],
        );
      });
      console.log('Identidade de auditoria criada.');
      break;
    }
  }
} finally {
  await database.close();
}
