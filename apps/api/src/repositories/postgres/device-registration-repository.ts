import type { DeviceRegistrationRepository } from '../contracts.js';
import { recordAudit } from './audit-repository.js';
import type { PostgresDatabase } from './database.js';

/** Consome o enrollment e cria o dispositivo na mesma transação. */
export class PostgresDeviceRegistrationRepository implements DeviceRegistrationRepository {
  constructor(private readonly database: PostgresDatabase) {}

  async consumeEnrollmentAndCreateDevice(input: {
    clinicId: string;
    enrollmentTokenHash: string;
    deviceId: string;
    deviceName: string;
    deviceSecretHash: string;
    signingPublicKey: string;
    signingKeyFingerprint: string;
    createdAt: string;
    requestId?: string | undefined;
  }): Promise<{ scopes: string[] } | null> {
    return this.database.transaction(async (client) => {
      const enrollment = await client.query<{ id: string; scopes: string[] }>(
        `SELECT e.id,e.scopes FROM device_enrollments e JOIN clinics c ON c.id=e.clinic_id
         WHERE e.clinic_id=$1 AND e.token_hash=$2 AND e.consumed_at IS NULL AND e.expires_at>$3
           AND c.status='active'
         FOR UPDATE OF e`,
        [input.clinicId, input.enrollmentTokenHash, input.createdAt],
      );
      const row = enrollment.rows[0];
      if (!row) return null;
      const scopes = row.scopes.filter((scope) => scope !== 'audit:read');
      if (scopes.length === 0) return null;
      const consumed = await client.query(
        `UPDATE device_enrollments SET consumed_at=$3
         WHERE clinic_id=$1 AND id=$2 AND consumed_at IS NULL`,
        [input.clinicId, row.id, input.createdAt],
      );
      if (consumed.rowCount !== 1) return null;
      await client.query(
        `INSERT INTO devices(clinic_id,id,name,secret_hash,scopes,status,created_at,signing_public_key,signing_key_fingerprint)
         VALUES ($1,$2,$3,$4,$5,'active',$6,$7,$8)`,
        [
          input.clinicId,
          input.deviceId,
          input.deviceName,
          input.deviceSecretHash,
          scopes,
          input.createdAt,
          input.signingPublicKey,
          input.signingKeyFingerprint,
        ],
      );
      await recordAudit(client, {
        principal: { clinicId: input.clinicId, deviceId: input.deviceId },
        action: 'device.register',
        requestId: input.requestId,
        status: 201,
      });
      return { scopes };
    });
  }
}
