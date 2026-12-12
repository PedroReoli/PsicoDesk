import type { FastifyPluginAsync } from 'fastify';
import { cursorSchema, syncPushSchema } from '@psicodesk/sync-protocol';
import { z } from 'zod';
import type { RealtimeHub } from '../services/realtime-hub.js';
import type { SyncService } from '../services/sync-service.js';
import { securedResponses, syncPullResultJsonSchema, syncPushResultJsonSchema } from './schemas.js';

const pullQuerySchema = z.object({
  cursor: cursorSchema,
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

/** Mantém as rotas legadas de envio e leitura incremental para clientes já implantados. */
export function syncRoutes(service: SyncService, realtime: RealtimeHub): FastifyPluginAsync {
  return async (app) => {
    app.post(
      '/v1/sync/push',
      {
        config: { auditAction: 'sync.legacy_push', auditInTransaction: true },
        preValidation: [app.authenticate],
        schema: {
          tags: ['sync'],
          summary: 'Enviar alterações cifradas com controle de revisão',
          deprecated: true,
          security: [{ bearerAuth: [] }],
          response: { 200: syncPushResultJsonSchema, ...securedResponses },
        },
      },
      async (request) => {
        const result = await service.push(
          request.principal,
          syncPushSchema.parse(request.body),
          request.id,
        );
        if (result.acceptedChangeIds.length > 0)
          realtime.publish(
            request.principal.clinicId,
            { type: 'sync.available', cursor: result.cursor },
            request.principal.deviceId,
          );
        return result;
      },
    );
    app.get(
      '/v1/sync/pull',
      {
        config: { auditAction: 'sync.legacy_pull' },
        preValidation: [app.authenticate],
        schema: {
          tags: ['sync'],
          summary: 'Receber alterações cifradas após cursor',
          deprecated: true,
          security: [{ bearerAuth: [] }],
          querystring: {
            type: 'object',
            properties: {
              cursor: { type: 'string', pattern: '^\\d+$', default: '0' },
              limit: { type: 'integer', minimum: 1, maximum: 500, default: 200 },
            },
          },
          response: { 200: syncPullResultJsonSchema, ...securedResponses },
        },
      },
      async (request) => {
        const query = pullQuerySchema.parse(request.query);
        return service.pull(request.principal, query.cursor, query.limit);
      },
    );
  };
}
