import fp from 'fastify-plugin';
import type { FastifyPluginAsync } from 'fastify';
import { errors } from '../domain/errors.js';
import type { AuditRepository } from '../repositories/postgres/audit-repository.js';

interface AuditPluginOptions {
  auditRepository: AuditRepository;
}

const auditPluginImplementation: FastifyPluginAsync<AuditPluginOptions> = async (app, options) => {
  app.addHook('onSend', async (request, reply, payload) => {
    const { auditAction, requireAudit, auditInTransaction } = request.routeOptions.config;
    if (!auditAction) return payload;

    const status = reply.statusCode;
    if (auditInTransaction && status < 400) return payload;
    const logFields = { action: auditAction, requestId: request.id, status };
    if (!request.principal) {
      // A rejected credential cannot establish the clinic or device that owns the event.
      request.log.info(logFields, 'audit request without verified identity');
      return payload;
    }

    try {
      await options.auditRepository.record({
        principal: request.principal,
        action: auditAction,
        requestId: request.id,
        status,
      });
    } catch {
      // Database errors can contain query parameters. Keep them out of the operational log.
      request.log.error(logFields, 'audit record failed');
      if (requireAudit && status < 400) throw errors.unavailable();
    }
    return payload;
  });
};

/** Registra operações declaradas nas rotas e exige trilha persistente para consultas de auditoria. */
export const auditPlugin = fp(auditPluginImplementation, { name: 'psicodesk-audit' });
