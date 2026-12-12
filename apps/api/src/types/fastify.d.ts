import type { Principal } from '../domain/types.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    auditAction?: string;
    requireAudit?: boolean;
    auditInTransaction?: boolean;
  }
  interface FastifyRequest {
    principal: Principal;
  }
  interface FastifyInstance {
    authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void>;
  }
}
