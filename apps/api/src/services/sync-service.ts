import { createHash } from 'node:crypto';
import type { SyncPush } from '@psicodesk/sync-protocol';
import { errors } from '../domain/errors.js';
import type { Principal, PullOutcome, PushOutcome } from '../domain/types.js';
import type { SyncRepository } from '../repositories/contracts.js';
import { requireScope } from './batch-service.js';

/** Autoriza e encaminha o protocolo incremental legado de sincronização. */
export class SyncService {
  constructor(private readonly repository: SyncRepository) {}

  async push(principal: Principal, input: SyncPush, requestId?: string): Promise<PushOutcome> {
    requireScope(principal, 'sync:write');
    if (input.deviceId !== principal.deviceId) throw errors.forbidden();
    for (const change of input.changes) {
      const payload = Buffer.from(change.payloadCiphertext, 'base64');
      const canonical = payload.toString('base64').replace(/=+$/, '');
      if (canonical !== change.payloadCiphertext.replace(/=+$/, ''))
        throw errors.badRequest('Payload cifrado inválido.');
      const digest = createHash('sha256').update(payload).digest('hex');
      if (digest !== change.payloadHash.toLowerCase())
        throw errors.badRequest('Hash do payload cifrado não confere.');
    }
    return this.repository.push(principal.clinicId, principal.deviceId, input, requestId);
  }

  async pull(principal: Principal, cursor: string, limit: number): Promise<PullOutcome> {
    requireScope(principal, 'sync:read');
    if (!/^\d+$/.test(cursor)) throw errors.badRequest('Cursor inválido.');
    if (!Number.isInteger(limit) || limit < 1 || limit > 500)
      throw errors.badRequest('Limite deve estar entre 1 e 500.');
    return this.repository.pull(principal.clinicId, principal.deviceId, cursor, limit);
  }
}
