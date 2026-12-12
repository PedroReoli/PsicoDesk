import type { AuthRepository } from '../contracts.js';
import type { DeviceIdentity, Scope } from '../../domain/types.js';
import type { DatabaseClient } from './database.js';

interface DeviceRow {
  clinic_id: string;
  device_id: string;
  secret_hash: string;
  status: 'active' | 'revoked';
  scopes: Scope[];
  name: string;
  signing_public_key: string | null;
  signing_key_fingerprint: string | null;
}

/** Consulta credenciais e atividade do dispositivo pela chave composta de clínica e dispositivo. */
export class PostgresAuthRepository implements AuthRepository {
  constructor(private readonly database: DatabaseClient) {}

  async findDevice(clinicId: string, deviceId: string): Promise<DeviceIdentity | null> {
    const result = await this.database.query<DeviceRow>(
      `SELECT d.clinic_id, d.id AS device_id, d.secret_hash, d.status, d.scopes, d.name,
              d.signing_public_key, d.signing_key_fingerprint
       FROM devices d JOIN clinics c ON c.id=d.clinic_id
       WHERE d.clinic_id=$1 AND d.id=$2 AND c.status='active'`,
      [clinicId, deviceId],
    );
    const row = result.rows[0];
    return row
      ? {
          clinicId: row.clinic_id,
          deviceId: row.device_id,
          secretHash: row.secret_hash,
          status: row.status,
          scopes: row.scopes,
          name: row.name,
          signingPublicKey: row.signing_public_key,
          signingKeyFingerprint: row.signing_key_fingerprint,
        }
      : null;
  }

  async touchDevice(clinicId: string, deviceId: string): Promise<void> {
    await this.database.query(
      'UPDATE devices SET last_seen_at = now() WHERE clinic_id = $1 AND id = $2',
      [clinicId, deviceId],
    );
  }
}
