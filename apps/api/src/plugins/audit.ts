import fp from 'fastify-plugin';
import type { FastifyPluginAsync } from 'fastify';
import type { AuditRepository } from '../repositories/postgres/audit-repository.js';
import type { AuditResult } from '../repositories/postgres/audit-repository.js';

interface AuditPluginOptions {
  auditRepository: AuditRepository;
}

const auditPluginImplementation: FastifyPluginAsync<AuditPluginOptions> = async (app, options) => {
  app.addHook('onResponse', async (request, reply) => {
    const routeConfig = request.routeOptions.config as
      | { auditAction?: string }
      | undefined;
    const action = routeConfig?.auditAction;
    if (!action) return;

    const statusCode = reply.statusCode;
    let result: AuditResult;
    if (statusCode < 400) {
      result = 'success';
    } else if (statusCode < 500) {
      result = 'denied';
    } else {
      result = 'failure';
    }

    try {
      await options.auditRepository.record({
        principal: {
          clinicId: request.principal?.clinicId ?? 'unknown',
          deviceId: request.principal?.deviceId ?? 'unknown',
        },
        action,
        requestId: request.id,
        status: statusCode,
      });
    } catch (error) {
      request.log.error({ error, action, requestId: request.id }, 'audit record failed');
    }
  });
};

export const auditPlugin = fp(auditPluginImplementation, { name: 'psicodesk-audit' });
