import { readFile } from 'node:fs/promises';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { errors } from '../domain/errors.js';
import {
  activateInput,
  createRecordInput,
  id,
  listInput,
  loginInput,
  moduleSchema,
  personSchema,
  recordInput,
  roleAssignment,
  roleSchema,
} from './schema.js';
import type { ClinicImport } from './import.js';
import type { ClinicService } from './service.js';

const cookieName = 'psicodesk_clinic';
const resource = z.object({ id });
const entry = z.object({ module: moduleSchema, id });
const session = (request: FastifyRequest) =>
  new RegExp(`(?:^|;\\s*)${cookieName}=([a-f0-9]{48})(?:;|$)`).exec(
    request.headers.cookie ?? '',
  )?.[1] ?? '';

export function clinicRoutes(
  service: ClinicService,
  importer: ClinicImport,
  production: boolean,
): FastifyPluginAsync {
  return async (app) => {
    function cookie(reply: FastifyReply, value: string, maxAge: number) {
      reply.header(
        'Set-Cookie',
        `${cookieName}=${value}; Path=/clinic/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${production ? '; Secure' : ''}`,
      );
    }

    const assets = [
      ['', 'index.html', 'text/html; charset=utf-8'],
      ['app.js', 'app.js', 'text/javascript; charset=utf-8'],
      ['styles.css', 'styles.css', 'text/css; charset=utf-8'],
    ] as const;
    app.get('/clinic', (_, reply) => reply.redirect('/clinic/'));
    for (const [path, file, mime] of assets) {
      const content = await readFile(new URL('../../clinic-web/' + file, import.meta.url));
      app.get('/clinic/' + path, (_, reply) =>
        reply
          .header(
            'Content-Security-Policy',
            "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
          )
          .header('Cache-Control', 'no-store')
          .type(mime)
          .send(content),
      );
    }

    await app.register(
      async (api) => {
        api.addHook('onRequest', (request, reply, done) => {
          reply.header('Cache-Control', 'no-store');
          if (request.method !== 'GET' && request.headers['x-psicodesk-clinic'] !== '1') {
            done(errors.forbidden());
            return;
          }
          done();
        });
        const authLimit = { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } };
        api.post('/login', authLimit, async (request, reply) => {
          const value = await service.login(loginInput.parse(request.body));
          cookie(reply, value, 8 * 60 * 60);
          return reply.code(204).send();
        });
        api.post('/activate', authLimit, async (request, reply) => {
          await service.activate(activateInput.parse(request.body));
          return reply.code(204).send();
        });
        api.post('/logout', async (request, reply) => {
          cookie(reply, '', 0);
          try {
            await service.logout(session(request));
          } catch (error) {
            if (!(error instanceof Error && 'statusCode' in error && error.statusCode === 401))
              throw error;
          }
          return reply.code(204).send();
        });
        api.post('/import/code', (request) =>
          service.withSession(session(request), true, (db, actor) => importer.issue(db, actor)),
        );
        api.post('/import', { ...authLimit, bodyLimit: 24 * 1024 * 1024 }, (request) =>
          importer.apply(
            request.headers.authorization?.match(/^Bearer ([a-f0-9]{48})$/)?.[1] ?? '',
            request.body,
          ),
        );
        api.get('/me', (request) =>
          service.withSession(session(request), false, async (_, actor) => service.me(actor)),
        );
        api.get('/team', (request) =>
          service.withSession(session(request), false, (db, actor) => service.listTeam(db, actor)),
        );
        api.post('/roles', (request) =>
          service.withSession(session(request), true, (db, actor) =>
            service.saveRole(db, actor, roleSchema.parse(request.body)),
          ),
        );
        api.put('/roles/:id', (request) =>
          service.withSession(session(request), true, (db, actor) => {
            const { version, ...role } = roleSchema
              .extend({ version: z.number().int().positive() })
              .parse(request.body);
            return service.saveRole(db, actor, role, resource.parse(request.params).id, version);
          }),
        );
        api.post('/team', (request) =>
          service.withSession(session(request), true, (db, actor) =>
            service.invite(db, actor, personSchema.parse(request.body)),
          ),
        );
        api.put('/team/:id', (request) =>
          service.withSession(session(request), true, async (db, actor) => {
            const { roleId, active } = roleAssignment.parse(request.body);
            await service.setStaff(db, actor, resource.parse(request.params).id, roleId, active);
            return { ok: true };
          }),
        );
        api.post('/team/:id/reset', (request) =>
          service.withSession(session(request), true, (db, actor) =>
            service.resetStaff(db, actor, resource.parse(request.params).id),
          ),
        );
        api.get('/professionals', (request) =>
          service.withSession(session(request), false, (db, actor) =>
            service.professionals(db, actor),
          ),
        );
        api.get('/patients/:id/links', (request) =>
          service.withSession(session(request), false, (db, actor) =>
            service.patientLinks(db, actor, resource.parse(request.params).id),
          ),
        );
        api.put('/patients/:id/links', (request) =>
          service.withSession(session(request), true, (db, actor) => {
            const links = z
              .array(id)
              .max(100)
              .transform((input) => [...new Set(input)])
              .parse(request.body);
            return service.patientLinks(db, actor, resource.parse(request.params).id, links);
          }),
        );
        api.get('/reports', (request) =>
          service.withSession(session(request), false, (db, actor) => service.reports(db, actor)),
        );
        api.get('/entries/:module', (request) =>
          service.withSession(session(request), false, (db, actor) => {
            const { module } = z.object({ module: moduleSchema }).parse(request.params);
            const { patientId, before } = listInput.parse(request.query);
            return service.list(db, actor, module, patientId, before);
          }),
        );
        api.post('/entries/:module', (request) =>
          service.withSession(session(request), true, (db, actor) => {
            const { module } = z.object({ module: moduleSchema }).parse(request.params);
            const { data, requestId } = createRecordInput.parse(request.body);
            return service.save(db, actor, module, data, requestId ? { requestId } : {});
          }),
        );
        api.put('/entries/:module/:id', (request) =>
          service.withSession(session(request), true, (db, actor) => {
            const { module, id } = entry.parse(request.params);
            const { version, data } = recordInput.required({ version: true }).parse(request.body);
            return service.save(db, actor, module, data, { entryId: id, version });
          }),
        );
      },
      { prefix: '/clinic/api' },
    );
  };
}
