import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { DeviceIdentity } from '../domain/types.js';
import { errors } from '../domain/errors.js';
import type { AuthRepository } from '../repositories/contracts.js';

/** Autentica dispositivos e verifica se suas credenciais continuam ativas. */
export class AuthService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly pepper: string,
  ) {}

  /** Confere a credencial do dispositivo e atualiza sua última atividade após autenticação válida. */
  async authenticateDevice(
    clinicId: string,
    deviceId: string,
    deviceSecret: string,
  ): Promise<DeviceIdentity> {
    const device = await this.repository.findDevice(clinicId, deviceId);
    const receivedHash = this.hashSecret(deviceSecret);
    const storedHash = device?.secretHash ?? '0'.repeat(64);
    const matches = safeHexEquals(storedHash, receivedHash);
    if (!device || device.status !== 'active' || !matches) throw errors.unauthenticated();
    await this.repository.touchDevice(clinicId, deviceId);
    return device;
  }

  /** Revalida a identidade e recupera os escopos vigentes do dispositivo. */
  async validatePrincipal(clinicId: string, deviceId: string): Promise<DeviceIdentity> {
    const device = await this.repository.findDevice(clinicId, deviceId);
    if (!device || device.status !== 'active') throw errors.unauthenticated();
    return device;
  }

  hashSecret(secret: string): string {
    return createHmac('sha256', this.pepper).update(secret, 'utf8').digest('hex');
  }

  static fingerprintSigningKey(publicKey: string): string {
    return createHash('sha256').update(Buffer.from(publicKey, 'base64')).digest('hex');
  }
}

function safeHexEquals(left: string, right: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}
