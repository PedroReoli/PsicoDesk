import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { errors } from '../domain/errors.js';
import type { AuditRepository } from '../repositories/postgres/audit-repository.js';

export const paging = z.strictObject({
  before: z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .refine((value) => BigInt(value) <= 9223372036854775807n)
    .optional(),
  result: z.enum(['success', 'denied', 'failure']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
const WEEK_MS = 7 * 24 * 60 * 60_000;

/** Expõe consulta paginada e resumo da clínica a uma identidade com audit:read. */
export function auditRoutes(repository: AuditRepository): FastifyPluginAsync {
  return async (app) => {
    app.addHook('onRequest', async (_request, reply) => {
      reply.header('cache-control', 'no-store');
    });
    app.addHook('preValidation', app.authenticate);
    app.addHook('preValidation', async ({ principal }) => {
      if (!principal.scopes.includes('audit:read')) throw errors.forbidden();
    });

    app.get(
      '/v1/audit/events',
      {
        config: {
          auditAction: 'audit.events_read',
          requireAudit: true,
          rateLimit: { max: 30, timeWindow: '1 minute' },
        },
        schema: {
          tags: ['audit'],
          summary: 'Listar eventos da clínica',
          security: [{ bearerAuth: [] }],
        },
      },
      async (request) => {
        const query = paging.parse(request.query);
        const rows = await repository.list(request.principal.clinicId, query);
        const items = rows.slice(0, query.limit);
        return { items, nextCursor: rows.length > query.limit ? (items.at(-1)?.id ?? null) : null };
      },
    );

    app.get(
      '/v1/audit/summary',
      {
        config: {
          auditAction: 'audit.summary_read',
          requireAudit: true,
          rateLimit: { max: 15, timeWindow: '1 minute' },
        },
        schema: {
          tags: ['audit'],
          summary: 'Contar eventos da clínica nos últimos sete dias',
          security: [{ bearerAuth: [] }],
        },
      },
      async ({ principal }) => {
        const since = new Date(Date.now() - WEEK_MS);
        return { since, totals: await repository.summarize(principal.clinicId, since) };
      },
    );
  };
}
