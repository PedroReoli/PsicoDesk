import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { documentApi } from './openapi/document.js';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { ZodError } from 'zod';
import { AppError, AuditWriteError } from './domain/errors.js';
import { authPlugin } from './plugins/auth.js';
import { auditPlugin } from './plugins/audit.js';
import type { HealthRepository } from './repositories/contracts.js';
import { authRoutes } from './routes/auth.js';
import { batchRoutes } from './routes/batches.js';
import { healthRoutes } from './routes/health.js';
import { realtimeRoutes } from './routes/realtime.js';
import { syncRoutes } from './routes/sync.js';
import { uploadRoutes } from './routes/uploads.js';
import type { AuthService } from './services/auth-service.js';
import type { BatchService } from './services/batch-service.js';
import type { DeviceRegistrationService } from './services/device-registration-service.js';
import type { DeviceDirectoryService } from './services/device-directory-service.js';
import type { RealtimeHub } from './services/realtime-hub.js';
import type { RealtimeTicketService } from './services/realtime-ticket-service.js';
import type { SyncService } from './services/sync-service.js';
import type { UploadService } from './services/upload-service.js';
import type { AuditRepository } from './repositories/postgres/audit-repository.js';
import { auditRoutes } from './routes/audit.js';
import { clinicRoutes } from './clinic/routes.js';
import type { ClinicImport } from './clinic/import.js';
import type { ClinicService } from './clinic/service.js';

export interface AppDependencies {
  jwtSecret: string;
  clinic?: { service: ClinicService; importer: ClinicImport };
  healthRepository: HealthRepository;
  authService: AuthService;
  deviceRegistrationService: DeviceRegistrationService;
  deviceDirectoryService: DeviceDirectoryService;
  batchService: BatchService;
  syncService: SyncService;
  uploadService: UploadService;
  realtime: RealtimeHub;
  realtimeTickets: RealtimeTicketService;
  auditRepository: AuditRepository;
  production?: boolean;
  trustedProxy?: string;
  logger?: FastifyBaseLogger | boolean;
}

/** Monta a API com dependências injetadas e retorna a instância pronta para ouvir ou receber testes. */
export async function buildApp(dependencies: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    logger: dependencies.logger ?? {
      level: 'info',
      serializers: {
        req(request) {
          return {
            method: request.method,
            url: request.url.startsWith('/clinic/')
              ? '/clinic/'
              : (request.url.split('?', 1)[0] ?? ''),
          };
        },
      },
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.body',
          'req.body.payloadBase64',
          'req.body.payloadCiphertext',
          "res.headers['set-cookie']",
        ],
        censor: '[REDACTED]',
      },
    },
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    bodyLimit: 28 * 1024 * 1024,
    trustProxy: dependencies.trustedProxy ?? false,
  });

  await app.register(rateLimit, {
    global: true,
    max: 100,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.ip ?? 'unknown-client',
  });
  await app.register(helmet, {
    contentSecurityPolicy: false,
  });
  await app.register(cors, {
    origin: dependencies.production
      ? false
      : ['http://localhost:1420', 'http://localhost:5173', 'http://localhost:3000'],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
    maxAge: 86400,
  });
  if (!dependencies.production) {
    await app.register(swagger, {
      transformObject: documentApi,
      openapi: {
        info: {
          title: 'Healthly API',
          version: '0.1.0',
          description:
            'Use apenas dados fictícios nesta interface. O portal usa cookie HttpOnly da mesma origem. Dispositivos usam JWT. O código Bearer da importação é independente. Nunca envie dados clínicos ou credenciais em parâmetros de busca. As alterações executadas nesta interface afetam o banco conectado.',
        },
        components: {
          securitySchemes: {
            patientSession: {
              type: 'http',
              scheme: 'bearer',
              description: 'Sessão exclusiva do paciente válida por 20 minutos.',
            },
            clinicSession: {
              type: 'apiKey',
              in: 'cookie',
              name: 'healthly_clinic',
              description:
                'Entre com POST /clinic/api/login na mesma origem. O navegador controla o cookie.',
            },
            importCode: {
              type: 'http',
              scheme: 'bearer',
              description: 'Código temporário obtido em POST /clinic/api/import/code.',
            },
            bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
          },
        },
      },
    });
    await app.register(swaggerUi, { routePrefix: '/documentation' });
  }
  await app.register(websocket, { options: { maxPayload: 1_024, perMessageDeflate: false } });
  await app.register(authPlugin, {
    jwtSecret: dependencies.jwtSecret,
    authService: dependencies.authService,
  });
  await app.register(auditPlugin, {
    auditRepository: dependencies.auditRepository,
  });

  app.setErrorHandler((error, request, reply) => {
    const requestId = request.id;
    if (error instanceof AuditWriteError) {
      request.log.error(
        { action: request.routeOptions.config.auditAction, requestId },
        'audit record failed',
      );
    }
    if (error instanceof ZodError) {
      return reply
        .code(400)
        .send({ error: 'INVALID_INPUT', message: 'Entrada inválida.', requestId });
    }
    if (error instanceof AppError) {
      return reply
        .code(error.statusCode)
        .send({ error: error.code, message: error.message, requestId });
    }
    const statusCode =
      typeof error === 'object' && error !== null && 'statusCode' in error
        ? error.statusCode
        : undefined;
    if (statusCode === 429) {
      return reply
        .code(429)
        .send({ error: 'RATE_LIMITED', message: 'Limite de requisições atingido.', requestId });
    }
    if (statusCode === 413) {
      return reply
        .code(413)
        .send({ error: 'BAD_REQUEST', message: 'Carga acima do limite.', requestId });
    }
    if (typeof error === 'object' && error !== null && 'validation' in error) {
      return reply
        .code(400)
        .send({ error: 'INVALID_INPUT', message: 'Entrada inválida.', requestId });
    }
    const internalError = error instanceof Error ? error : new Error('Unknown request failure');
    request.log.error(
      {
        errorName: internalError.name,
        errorCode: 'code' in internalError ? internalError.code : undefined,
        requestId,
      },
      'request failed',
    );
    return reply.code(500).send({ error: 'INTERNAL_ERROR', message: 'Falha interna.', requestId });
  });

  await app.register(healthRoutes(dependencies.healthRepository));
  await app.register(
    authRoutes(
      dependencies.authService,
      dependencies.deviceRegistrationService,
      dependencies.deviceDirectoryService,
    ),
  );
  await app.register(batchRoutes(dependencies.batchService, dependencies.realtime));
  await app.register(syncRoutes(dependencies.syncService, dependencies.realtime));
  await app.register(uploadRoutes(dependencies.uploadService));
  await app.register(
    realtimeRoutes(dependencies.realtime, dependencies.realtimeTickets, dependencies.authService),
  );
  await app.register(auditRoutes(dependencies.auditRepository));
  if (dependencies.clinic) {
    await app.register(
      clinicRoutes(
        dependencies.clinic.service,
        dependencies.clinic.importer,
        Boolean(dependencies.production),
      ),
    );
  }
  await app.ready();
  return app;
}
