import { query as opsQuery, operation } from './operations.js';
import { readFile } from 'node:fs/promises';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { researchInput, researchQuery, reviewQuery } from './research.js';
import { tissInput } from './tiss.js';
import { manageAccess, patientLogin, patientAction } from './patient.js';
import { signInput } from './signature.js';
import { digest } from './crypto.js';
import { errors } from '../domain/errors.js';
import {
  reminderInput,
  reservationInvite,
  reservationResponse,
  activateInput,
  attendanceQuery,
  auditQuery,
  summaryInput,
  summaryQuery,
  consentInput,
  observationInput,
  observationPair,
  followUpQuery,
  followUpInput,
  encounterInput,
  groupSessionInput,
  groupAmendInput,
  createRecordInput,
  id,
  listInput,
  loginInput,
  mfaStart,
  mfaConfirm,
  moduleSchema,
  personSchema,
  profileSchema,
  recordInput,
  reportInput,
  restrictedInput,
  roleAssignment,
  roleSchema,
  updateRoleSchema,
} from './schema.js';
import type { ClinicImport } from './import.js';
import type { PoolClient } from 'pg';
import type { Actor, ClinicService } from './service.js';

const cookieName = 'healthly_clinic';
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
      ['patient.webmanifest', 'patient.webmanifest', 'application/manifest+json'],
      ['patient-icon.png', 'patient-icon.png', 'image/png'],
      ['paciente', 'patient.html', 'text/html; charset=utf-8'],
      ['patient.js', 'patient.js', 'text/javascript; charset=utf-8'],
      ['patient.css', 'patient.css', 'text/css; charset=utf-8'],
      ['reserva', 'reservation.html', 'text/html; charset=utf-8'],
      ['reservation.js', 'reservation.js', 'text/javascript; charset=utf-8'],
      ['', 'index.html', 'text/html; charset=utf-8'],
      ['attendance.js', 'attendance.js', 'text/javascript; charset=utf-8'],
      ['attendance.css', 'attendance.css', 'text/css; charset=utf-8'],
      ['summary.js', 'summary.js', 'text/javascript; charset=utf-8'],
      ['groups.js', 'groups.js', 'text/javascript; charset=utf-8'],
      ['consents.js', 'consents.js', 'text/javascript; charset=utf-8'],
      ['observations.js', 'observations.js', 'text/javascript; charset=utf-8'],
      ['follow-ups.js', 'follow-ups.js', 'text/javascript; charset=utf-8'],
      ['follow-ups.css', 'follow-ups.css', 'text/css; charset=utf-8'],
      ['reports.js', 'reports.js', 'text/javascript; charset=utf-8'],
      ['reports.css', 'reports.css', 'text/css; charset=utf-8'],
      ['research.js', 'research.js', 'text/javascript; charset=utf-8'],
      ['odontogram.js', 'odontogram.js', 'text/javascript; charset=utf-8'],
      ['odontogram.css', 'odontogram.css', 'text/css; charset=utf-8'],
      ['history-filter.js', 'history-filter.js', 'text/javascript; charset=utf-8'],
      ['care.js', 'care.js', 'text/javascript; charset=utf-8'],
      ['operations.js', 'operations.js', 'text/javascript; charset=utf-8'],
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
            "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'" +
              (path === 'paciente' ? "; manifest-src 'self'; img-src 'self'" : ''),
          )
          .header('Cache-Control', 'no-store')
          .type(mime)
          .send(content),
      );
    }

    await app.register(
      async (api) => {
        function authorized<T>(
          request: FastifyRequest,
          write: boolean,
          work: (db: PoolClient, actor: Actor) => Promise<T>,
        ) {
          // Only route templates, never the raw patient URL, enter denial logs.
          const operation = request.method + ' ' + request.routeOptions.url;
          const binding = request.headers['x-healthly-session'];
          if (binding !== undefined && binding !== digest('portal:' + session(request)))
            throw errors.unauthenticated();
          const expected = request.headers['x-healthly-actor'];
          return service.withSession(
            session(request),
            write,
            work,
            operation,
            typeof expected === 'string' ? expected : undefined,
            operation.includes('/patients/:id/')
              ? resource.safeParse(request.params).data?.id
              : undefined,
          );
        }
        api.addHook('onRequest', (request, reply, done) => {
          reply.header('Cache-Control', 'no-store');
          reply.header('Referrer-Policy', 'no-referrer');
          if (request.headers['sec-fetch-site'] === 'cross-site') {
            done(errors.forbidden());
            return;
          }
          if (request.method !== 'GET' && request.headers['x-healthly-clinic'] !== '1') {
            done(errors.forbidden());
            return;
          }
          done();
        });
        const authLimit = { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } };
        api.post('/schedule/:id/reminder', authLimit, async (request) =>
          authorized(request, true, (db, actor) =>
            service.prepareReminder(
              db,
              actor,
              resource.parse(request.params).id,
              reminderInput.parse(request.body).version,
            ),
          ),
        );
        api.post('/schedule/:id/invitation', authLimit, async (request) =>
          authorized(request, true, (db, actor) =>
            service.reservationInvite(
              db,
              actor,
              resource.parse(request.params).id,
              reservationInvite.parse(request.body),
            ),
          ),
        );
        api.get('/operations', (request) =>
          authorized(request, false, (db, actor) =>
            service.operations.list(
              db,
              actor,
              opsQuery.parse(request.query),
              digest(session(request)),
            ),
          ),
        );
        api.post('/operations', (request) =>
          authorized(request, true, (db, actor) =>
            service.operations.save(
              db,
              actor,
              operation.parse(request.body),
              digest(session(request)),
            ),
          ),
        );
        api.get('/patient/inbox', (request) =>
          authorized(request, false, (db, actor) => service.portal.inbox(db, actor)),
        );
        api.post('/rnds/preflight', authLimit, (request) =>
          authorized(request, false, (db, actor) => service.checkBundle(db, actor, request.body)),
        );
        api.post('/billing/:id/tiss', authLimit, (request) =>
          authorized(request, true, (db, actor) =>
            service.tiss(
              db,
              actor,
              resource.parse(request.params).id,
              tissInput.parse(request.body),
            ),
          ),
        );
        api.post('/patients/:id/portal', authLimit, (request) =>
          authorized(request, true, (db, actor) =>
            service.portal.manage(
              db,
              actor,
              resource.parse(request.params).id,
              manageAccess.parse(request.body),
            ),
          ),
        );
        api.post('/patients/:id/care-reports/:reportId/signature', authLimit, (request) =>
          authorized(request, true, (db, actor) => {
            const params = resource.extend({ reportId: id }).parse(request.params);
            return service.signReport(
              db,
              actor,
              params.id,
              params.reportId,
              signInput.parse(request.body),
            );
          }),
        );
        api.post('/patient/login', authLimit, (request) =>
          service.portal.login(patientLogin.parse(request.body)),
        );
        api.post(
          '/patient/session',
          { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
          (request) =>
            service.portal.run(
              /^Bearer ([a-f0-9]{48})$/.exec(request.headers.authorization ?? '')?.[1] ?? '',
              patientAction.parse(request.body),
            ),
        );
        api.post('/reservation', authLimit, async (request) =>
          service.reservationResponse(reservationResponse.parse(request.body)),
        );
        api.post('/login', authLimit, async (request, reply) => {
          const value = await service.login(loginInput.parse(request.body));
          cookie(reply, value, 8 * 60 * 60);
          return reply.code(204).send();
        });
        for (const action of ['start', 'confirm', 'disable'] as const) {
          api.post('/mfa/' + action, authLimit, async (request, reply) => {
            const result = await authorized(request, true, (db, actor) =>
              action === 'confirm'
                ? service.mfa.confirm(
                    db,
                    actor,
                    session(request),
                    mfaConfirm.parse(request.body).code,
                  )
                : service.mfa.begin(
                    db,
                    actor,
                    session(request),
                    mfaStart.parse(request.body),
                    action === 'disable',
                  ),
            );
            if ('denied' in result) throw errors.forbidden();
            if (action !== 'start') cookie(reply, '', 0);
            return result;
          });
        }
        api.post('/activate', authLimit, async (request, reply) => {
          await service.activate(activateInput.parse(request.body));
          return reply.code(204).send();
        });
        api.post('/logout', async (request, reply) => {
          const binding = request.headers['x-healthly-session'];
          if (binding !== undefined && binding !== digest('portal:' + session(request)))
            throw errors.unauthenticated();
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
          authorized(request, true, (db, actor) => importer.issue(db, actor)),
        );
        api.post('/import', { ...authLimit, bodyLimit: 24 * 1024 * 1024 }, (request) =>
          importer.apply(
            request.headers.authorization?.match(/^Bearer ([a-f0-9]{48})$/)?.[1] ?? '',
            request.body,
          ),
        );
        api.post('/session/activity', async (request, reply) => {
          await authorized(request, true, (db) => service.activity(db, session(request)));
          return reply.code(204).send();
        });
        api.get('/me', (request) =>
          authorized(request, false, async (_, actor) => ({
            ...service.me(actor),
            sessionBinding: digest('portal:' + session(request)),
          })),
        );
        api.get('/team', (request) =>
          authorized(request, false, (db, actor) => service.listTeam(db, actor)),
        );
        api.post('/roles', (request) =>
          authorized(request, true, (db, actor) =>
            service.saveRole(db, actor, roleSchema.parse(request.body)),
          ),
        );
        api.get('/roles/:id/impact', (request) =>
          authorized(request, false, (db, actor) =>
            service.roleImpact(db, actor, resource.parse(request.params).id),
          ),
        );
        api.get('/roles/:id/history', (request) =>
          authorized(request, false, (db, actor) =>
            service.roleHistory(
              db,
              actor,
              resource.parse(request.params).id,
              auditQuery.pick({ before: true }).parse(request.query).before,
            ),
          ),
        );
        api.put('/roles/:id', (request) =>
          authorized(request, true, (db, actor) => {
            const { version, expectedMembership, ...role } = updateRoleSchema.parse(request.body);
            return service.saveRole(
              db,
              actor,
              role,
              resource.parse(request.params).id,
              version,
              expectedMembership,
            );
          }),
        );
        api.post('/team', (request) =>
          authorized(request, true, (db, actor) =>
            service.invite(db, actor, personSchema.parse(request.body)),
          ),
        );
        api.put('/team/:id', (request) =>
          authorized(request, true, async (db, actor) => {
            const { roleId, active } = roleAssignment.parse(request.body);
            await service.setStaff(db, actor, resource.parse(request.params).id, roleId, active);
            return { ok: true };
          }),
        );
        api.put('/team/:id/profile', (request) =>
          authorized(request, true, (db, actor) =>
            service.setProfile(
              db,
              actor,
              resource.parse(request.params).id,
              profileSchema.parse(request.body),
            ),
          ),
        );
        api.post('/team/:id/revoke', (request) =>
          authorized(request, true, (db, actor) =>
            service.revokeSessions(db, actor, resource.parse(request.params).id),
          ),
        );
        api.post('/team/:id/reset', (request) =>
          authorized(request, true, (db, actor) =>
            service.resetStaff(db, actor, resource.parse(request.params).id),
          ),
        );
        api.get('/professionals', (request) =>
          authorized(request, false, (db, actor) => service.professionals(db, actor)),
        );
        api.get('/patients/:id/links', (request) =>
          authorized(request, false, (db, actor) =>
            service.patientLinks(db, actor, resource.parse(request.params).id),
          ),
        );
        api.put('/patients/:id/links', (request) =>
          authorized(request, true, (db, actor) => {
            const links = z
              .array(id)
              .max(100)
              .transform((input) => [...new Set(input)])
              .parse(request.body);
            return service.patientLinks(db, actor, resource.parse(request.params).id, links);
          }),
        );
        api.get('/audit', (request) =>
          authorized(request, false, (db, actor) =>
            service.auditTrail(db, actor, auditQuery.parse(request.query)),
          ),
        );
        api.get('/patients/:id/care-summary', (request) =>
          authorized(request, false, (db, actor) =>
            service.careSummary(
              db,
              actor,
              resource.parse(request.params).id,
              summaryQuery.parse(request.query),
            ),
          ),
        );
        api.get('/patients/:id/care-summary/comparison', (request) =>
          authorized(request, false, (db, actor) =>
            service.compareSummary(
              db,
              actor,
              resource.parse(request.params).id,
              summaryQuery.parse(request.query),
            ),
          ),
        );
        api.post('/patients/:id/care-summary', (request) =>
          authorized(request, true, (db, actor) =>
            service.reviewSummary(
              db,
              actor,
              resource.parse(request.params).id,
              summaryInput.parse(request.body),
            ),
          ),
        );
        api.get('/patients/:id/consents', (request) =>
          authorized(request, false, (db, actor) =>
            service.consents(
              db,
              actor,
              resource.parse(request.params).id,
              listInput.pick({ before: true }).parse(request.query).before,
            ),
          ),
        );
        api.post('/patients/:id/consents', (request) =>
          authorized(request, true, (db, actor) =>
            service.recordConsent(
              db,
              actor,
              resource.parse(request.params).id,
              consentInput.parse(request.body),
            ),
          ),
        );
        api.get('/patients/:id/observations', (request) =>
          authorized(request, false, (db, actor) =>
            service.observations(
              db,
              actor,
              resource.parse(request.params).id,
              listInput.pick({ before: true }).parse(request.query).before,
            ),
          ),
        );
        api.get('/patients/:id/observations/comparison', (request) =>
          authorized(request, false, (db, actor) =>
            service.compareObservations(
              db,
              actor,
              resource.parse(request.params).id,
              observationPair.parse(request.query),
            ),
          ),
        );
        api.post('/patients/:id/observations', (request) =>
          authorized(request, true, (db, actor) =>
            service.recordObservation(
              db,
              actor,
              resource.parse(request.params).id,
              observationInput.parse(request.body),
            ),
          ),
        );
        api.get('/research', (request) =>
          authorized(request, false, (db, actor) =>
            service.researchList(db, actor, researchQuery.parse(request.query)),
          ),
        );
        api.get('/research/reviews', (request) =>
          authorized(request, false, (db, actor) =>
            service.researchReviews(db, actor, reviewQuery.parse(request.query)),
          ),
        );
        api.post('/research', (request) =>
          authorized(request, true, (db, actor) =>
            service.researchChange(db, actor, researchInput.parse(request.body)),
          ),
        );
        api.get('/care/follow-ups', (request) =>
          authorized(request, false, (db, actor) =>
            service.followUps(db, actor, followUpQuery.parse(request.query)),
          ),
        );
        api.get('/patients/:id/follow-up-team', (request) =>
          authorized(request, false, (db, actor) =>
            service.followUpTeam(db, actor, resource.parse(request.params).id),
          ),
        );
        api.post('/patients/:id/follow-ups', (request) =>
          authorized(request, true, (db, actor) =>
            service.changeFollowUp(
              db,
              actor,
              resource.parse(request.params).id,
              followUpInput.parse(request.body),
            ),
          ),
        );
        api.get('/care/groups/:id/amendments', (request) =>
          authorized(request, false, (db, actor) =>
            service.groupAmendments(
              db,
              actor,
              resource.parse(request.params).id,
              z
                .strictObject({ before: z.coerce.number().int().min(1).max(2147483647).optional() })
                .parse(request.query).before,
            ),
          ),
        );
        api.post('/care/groups/:id/amendments', (request) =>
          authorized(request, true, (db, actor) =>
            service.amendGroup(
              db,
              actor,
              resource.parse(request.params).id,
              groupAmendInput.parse(request.body),
            ),
          ),
        );
        api.get('/care/groups', (request) =>
          authorized(request, false, (db, actor) =>
            service.groupSessions(
              db,
              actor,
              listInput.pick({ before: true }).parse(request.query).before,
            ),
          ),
        );
        api.post('/care/groups', { bodyLimit: 1024 * 1024 }, (request) =>
          authorized(request, true, (db, actor) =>
            service.recordGroup(db, actor, groupSessionInput.parse(request.body)),
          ),
        );
        api.get('/care/patients', (request) =>
          authorized(request, false, (db, actor) =>
            service.carePatients(
              db,
              actor,
              listInput.pick({ before: true }).parse(request.query).before,
            ),
          ),
        );
        api.get('/care/templates', (request) =>
          authorized(request, false, async (_, actor) => service.templates(actor)),
        );
        api.get('/patients/:id/care-reports', (request) =>
          authorized(request, false, (db, actor) =>
            service.careReports(
              db,
              actor,
              resource.parse(request.params).id,
              listInput.pick({ before: true }).parse(request.query).before,
            ),
          ),
        );
        api.post('/patients/:id/care-reports', (request) =>
          authorized(request, true, (db, actor) =>
            service.changeReport(
              db,
              actor,
              resource.parse(request.params).id,
              reportInput.parse(request.body),
            ),
          ),
        );
        api.post('/patients/:id/care-reports/:reportId/print', (request) =>
          authorized(request, false, (db, actor) => {
            const params = resource.extend({ reportId: id }).parse(request.params);
            return service.printReport(db, actor, params.id, params.reportId);
          }),
        );
        api.get('/patients/:id/restricted-notes/:entryId', (request) =>
          authorized(request, false, (db, actor) => {
            const params = resource.extend({ entryId: id }).parse(request.params);
            return service.clinicalEntry(db, actor, params.id, params.entryId, true);
          }),
        );
        api.get('/patients/:id/restricted-notes', (request) =>
          authorized(request, false, (db, actor) =>
            service.restrictedNotes(
              db,
              actor,
              resource.parse(request.params).id,
              listInput.pick({ before: true }).parse(request.query).before,
            ),
          ),
        );
        api.post('/patients/:id/restricted-notes', (request) =>
          authorized(request, true, (db, actor) =>
            service.addRestrictedNote(
              db,
              actor,
              resource.parse(request.params).id,
              restrictedInput.parse(request.body),
            ),
          ),
        );
        api.get('/patients/:id/encounters/:entryId', (request) =>
          authorized(request, false, (db, actor) => {
            const params = resource.extend({ entryId: id }).parse(request.params);
            return service.clinicalEntry(db, actor, params.id, params.entryId, false);
          }),
        );
        api.get('/patients/:id/encounters', (request) =>
          authorized(request, false, async (db, actor) => {
            const patientId = resource.parse(request.params).id;
            const { before } = listInput.pick({ before: true }).parse(request.query);
            return service.list(db, actor, 'records', patientId, before);
          }),
        );
        api.post('/patients/:id/encounters', (request) =>
          authorized(request, true, (db, actor) =>
            service.recordEncounter(
              db,
              actor,
              resource.parse(request.params).id,
              encounterInput.parse(request.body),
            ),
          ),
        );
        api.get('/reports/attendance', (request) =>
          authorized(request, false, (db, actor) =>
            service.attendance(db, actor, attendanceQuery.parse(request.query)),
          ),
        );
        api.get('/reports', (request) =>
          authorized(request, false, (db, actor) => service.reports(db, actor)),
        );
        api.get('/entries/:module', (request) =>
          authorized(request, false, (db, actor) => {
            const { module } = z.object({ module: moduleSchema }).parse(request.params);
            const { patientId, before } = listInput.parse(request.query);
            return service.list(db, actor, module, patientId, before);
          }),
        );
        api.post('/entries/:module', (request) =>
          authorized(request, true, (db, actor) => {
            const { module } = z.object({ module: moduleSchema }).parse(request.params);
            const { data, requestId } = createRecordInput.parse(request.body);
            return service.save(db, actor, module, data, requestId ? { requestId } : {});
          }),
        );
        api.put('/entries/:module/:id', (request) =>
          authorized(request, true, (db, actor) => {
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
