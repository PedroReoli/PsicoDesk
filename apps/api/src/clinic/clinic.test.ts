import { totp } from './totp.js';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { PostgresDatabase } from '../repositories/postgres/database.js';
import { buildDeterministicTestApp } from '../testing/test-app.js';
import { nextResearch } from './research.js';
import { ClinicCipher, digest, token } from './crypto.js';
import { ClinicImport } from './import.js';
import { ClinicService } from './service.js';

const url = process.env.CLINIC_TEST_DATABASE_URL;
const key = '91'.repeat(32);
const password = 'somente-uma-senha-de-teste';

describe.skipIf(!url)('Clínica Multi-PC com PostgreSQL', () => {
  let db: PostgresDatabase;
  let app: FastifyInstance;
  const pins: Record<string, string> = {};

  beforeEach(async () => {
    db = new PostgresDatabase(url!);
    ({ app } = await buildDeterministicTestApp({
      production: true,
      clinic: {
        service: new ClinicService(db, key, 'https://meet.google.com', pins),
        importer: new ClinicImport(db, key),
      },
    }));
  });
  afterEach(async () => {
    await app?.close();
    await db?.close();
  });

  async function api(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    cookie?: string,
    payload?: object,
    expected = 200,
    authorization?: string,
  ) {
    const response = await app.inject({
      method,
      url: '/clinic/api/' + path,
      headers: {
        'x-healthly-clinic': '1',
        ...(cookie ? { cookie } : {}),
        ...(authorization ? { authorization } : {}),
      },
      ...(payload ? { payload } : {}),
    });
    expect(response.statusCode, response.body).toBe(expected);
    return response;
  }

  async function login(clinicId: string, username: string, code?: string) {
    if (code) await api('POST', 'activate', undefined, { clinicId, username, password, code }, 204);
    const signin = await api('POST', 'login', undefined, { clinicId, username, password }, 204);
    const header = String(signin.headers['set-cookie']);
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Secure');
    return header.split(';')[0]!;
  }

  async function newClinic() {
    const clinicId = randomUUID();
    const owner = randomUUID();
    const code = token();
    await db.query('INSERT INTO clinics(id,name) VALUES ($1,$2)', [clinicId, 'Clínica sintética']);
    await db.query(
      "INSERT INTO clinic_staff(clinic_id,id,username,name,activation_hash,activation_expires_at) VALUES ($1,$2,'titular','Titular',$3,now()+interval '1 day')",
      [clinicId, owner, digest(code)],
    );
    return { clinicId, owner, cookie: await login(clinicId, 'titular', code) };
  }

  test('gestão controla agenda de salas, movimentos e encerramento de sessão', async () => {
    const { clinicId, cookie } = await newClinic();
    const create = async (values: object, status = 200) =>
      (
        await api(
          'POST',
          'operations',
          cookie,
          { action: 'create', item: { title: 'Teste', detail: 'Detalhes', ...values } },
          status,
        )
      ).json();
    await create({ category: 'retention', responsible: 'Equipe', due: '2030-01-01' });
    await create(
      {
        category: 'shift',
        responsible: 'Equipe',
        starts: '2030-01-01T10:00:00Z',
        ends: '2030-01-01T09:00:00Z',
      },
      400,
    );
    const room = await create({ category: 'room' });
    const booking = {
      category: 'booking',
      roomId: room.id,
      starts: '2030-01-01T10:00:00Z',
      ends: '2030-01-01T11:00:00Z',
    };
    const slot = await create(booking);
    await create(booking, 409);
    await api('POST', 'operations', cookie, {
      action: 'update',
      ...slot,
      decision: 'cancel',
      detail: 'Cancelada',
    });
    await create(booking);
    const stock = await create({
      category: 'stock',
      quantity: 3,
      minimum: 1,
      batch: 'L1',
      due: '2030-01-01',
    });
    const move = { action: 'update', ...stock, decision: 'consume', detail: 'Uso interno' };
    await api('POST', 'operations', cookie, { ...move, quantity: 4 }, 409);
    await api('POST', 'operations', cookie, { ...move, quantity: 2 });
    const list = (await api('GET', 'operations?category=stock', cookie)).json();
    expect(list.items[0].quantity).toBe(1);
    expect(list.sessions[0].current).toBe(true);
    const other = await api(
      'POST',
      'login',
      undefined,
      { clinicId, username: 'titular', password },
      204,
    );
    const sessions = (await api('GET', 'operations', cookie)).json().sessions;
    const remote = sessions.find((s: { current: boolean }) => !s.current);
    await api('POST', 'operations', cookie, { action: 'revoke', id: remote.id });
    await api('GET', 'me', String(other.headers['set-cookie']).split(';')[0], undefined, 401);
  });
  test('portal limita a conta ao paciente, confirma agenda e invalida a sessão', async () => {
    const { owner, cookie } = await newClinic();
    const create = async (name: string) =>
      (await api('POST', 'entries/patients', cookie, { data: { name, notes: 'restrito' } })).json()
        .id;
    const p = await create('Pessoa titular'),
      other = await create('Outra pessoa');
    const path = 'patients/' + p + '/portal';
    const charge = (
      await api('POST', 'entries/billing', cookie, {
        data: { patientId: p, amount: 1099, dueDate: '2030-01-01', description: 'Consulta' },
      })
    ).json();
    const { tissExample } = await import('./tiss.js');
    const guide = 'billing/' + charge.id + '/tiss';
    expect((await api('POST', guide, cookie, tissExample)).json().xml).toContain('>10.99<');
    await api('POST', guide, cookie, { ...tissExample, version: 2 }, 409);
    const account = (await api('POST', path, cookie, { action: 'issue' })).json();
    const login = { ...account, password };
    const initial = (await api('POST', 'patient/login', undefined, login)).json().session;
    const session = (
      await api('POST', 'patient/login', undefined, { account: account.account, password })
    ).json().session;
    await api('POST', 'patient/session', undefined, { action: 'home' }, 401, 'Bearer ' + initial);
    await api('POST', 'patient/session', cookie, { action: 'home' }, 401);
    await api('POST', 'patient/login', undefined, login, 401);
    const call = async (body: object, status = 200) =>
      (await api('POST', 'patient/session', undefined, body, status, 'Bearer ' + session)).json();
    const home = await call({ action: 'home' });
    expect(home.name).toBe('Pessoa titular');
    const notice = (
      await api('POST', 'operations', cookie, {
        action: 'create',
        item: { category: 'policy', title: 'Aviso', detail: 'Teste', contact: 'Contato' },
      })
    ).json();
    await call({ action: 'acknowledge', id: notice.id });
    expect((await call({ action: 'requests' })).policy.seen).toBeTruthy();
    await call({ action: 'acknowledge', id: notice.id });
    const receipts = (await api('GET', 'operations?category=notice', cookie)).json().items;
    expect(receipts).toHaveLength(1);
    expect(receipts[0].policyId).toBe(notice.id);
    expect(JSON.stringify(await call({ action: 'profileExport' }))).not.toContain('restrito');
    const ticket = await call({ action: 'privacy', type: 'access', detail: 'Cópia do cadastro' });
    expect((await call({ action: 'requests' })).requests[0].id).toBe(ticket.id);
    await api('POST', 'operations', cookie, {
      action: 'update',
      ...ticket,
      decision: 'start',
      detail: 'Em análise',
    });
    await api(
      'POST',
      'operations',
      cookie,
      { action: 'update', ...ticket, decision: 'complete', detail: 'Em análise' },
      409,
    );
    expect((await call({ action: 'requests' })).requests[0].response).toBe('Em análise');
    expect((await call({ action: 'history', section: 'billing' })).items[0]).toEqual({
      amount: 1099,
      dueDate: '2030-01-01',
      paid: 0,
      status: 'pending',
    });
    expect(JSON.stringify(home)).not.toContain('restrito');
    const slot = async (patientId: string, h: string) =>
      (
        await api('POST', 'entries/schedule', cookie, {
          data: {
            patientId,
            professionalId: owner,
            status: 'scheduled',
            kind: 'individual',
            startsAt: '2035-05-04T' + h + ':00:00Z',
            endsAt: '2035-05-04T' + h + ':30:00Z',
          },
        })
      ).json().id;
    const mine = await slot(p, '10'),
      theirs = await slot(other, '12');
    expect(
      (await call({ action: 'history', section: 'schedule' })).items.map(
        (i: { id: string }) => i.id,
      ),
    ).toEqual([mine]);
    await call({ action: 'confirm', id: theirs, version: 1 }, 409);
    await call({ action: 'confirm', id: mine, version: 1 });
    await call({ action: 'confirm', id: mine, version: 1 }, 409);
    await call({ action: 'message', text: 'Alterar horário' });
    expect((await api('GET', 'patient/inbox', cookie)).json().items[0].id).toBe(p);
    const reply = await api('POST', path, cookie, { action: 'reply', text: 'Em análise' });
    expect(reply.json().messages).toHaveLength(2);
    expect((await api('GET', 'patient/inbox', cookie)).json().items).toHaveLength(0);
    await call({ action: 'download', id: randomUUID() }, 404);
    await api('POST', path, cookie, { action: 'revoke' });
    await call({ action: 'home' }, 401);
  });
  test('convite expõe só o horário, permite revogar e confirma uma única vez', async () => {
    const { clinicId, owner, cookie } = await newClinic();
    const patientId = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Pessoa de teste' } })
    ).json().id;
    const data = {
      patientId,
      professionalId: owner,
      status: 'scheduled',
      kind: 'individual',
      startsAt: '2035-05-04T12:00:00Z',
      endsAt: '2035-05-04T13:00:00Z',
    };
    const { id } = (await api('POST', 'entries/schedule', cookie, { data })).json();
    const path = 'schedule/' + id + '/invitation';
    const issue = { version: 1, action: 'issue' };
    await api('POST', path, undefined, issue, 401);
    const first = (await api('POST', path, cookie, issue)).json();
    await api('POST', path, cookie, issue, 409);
    const view = { action: 'view', invitation: first.invitation };
    expect((await api('POST', 'reservation', undefined, view)).json()).toEqual({
      startsAt: data.startsAt,
      endsAt: data.endsAt,
      confirmed: false,
    });
    await api('POST', path, cookie, { action: 'revoke', version: 2 });
    await api('POST', 'reservation', undefined, view, 404);
    const { invitation } = (
      await api('POST', path, cookie, { action: 'issue', version: 3 })
    ).json();
    await api(
      'POST',
      'reservation',
      undefined,
      { action: 'view', invitation: 'Z'.repeat(100) },
      404,
    );
    const responses = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: 'POST',
          url: '/clinic/api/reservation',
          headers: { 'x-healthly-clinic': '1' },
          payload: { action: 'confirm', invitation },
        }),
      ),
    );
    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 404]);
    const updated = (await api('GET', 'entries/schedule', cookie)).json().items[0];
    expect(updated.data.status).toBe('confirmed');
    expect(updated.version).toBe(5);
    const events = await db.query(
      "SELECT metadata FROM audit_events WHERE clinic_id=$1 AND action='clinic.invitation.confirm'",
      [clinicId],
    );
    expect(events.rows).toHaveLength(1);
    expect(JSON.stringify(events.rows)).not.toContain(invitation);
    expect(JSON.stringify(events.rows)).not.toContain(patientId);
  }, 15000);

  test('permite escolher apenas horários ofertados ainda livres, mantendo a duração', async () => {
    const { owner, cookie } = await newClinic();
    const patientId = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Exemplo' } })
    ).json().id;
    const data = {
      patientId,
      professionalId: owner,
      status: 'scheduled',
      kind: 'individual',
      startsAt: '2035-05-04T12:00:00Z',
      endsAt: '2035-05-04T13:00:00Z',
    };
    const { id } = (await api('POST', 'entries/schedule', cookie, { data })).json();
    const path = 'schedule/' + id + '/invitation';
    const alternatives = ['2035-05-05T12:00:00.000Z', '2035-05-06T12:00:00.000Z'];
    const { invitation } = (
      await api('POST', path, cookie, { version: 1, action: 'issue', alternatives })
    ).json();
    const read = async () =>
      (await api('POST', 'reservation', undefined, { invitation, action: 'view' })).json();
    expect((await read()).alternatives).toHaveLength(2);
    await api('POST', 'entries/schedule', cookie, {
      data: { ...data, startsAt: alternatives[0], endsAt: '2035-05-05T13:00:00Z' },
    });
    expect((await read()).alternatives).toHaveLength(1);
    for (const choice of [alternatives[0], '2035-05-07T12:00:00Z'])
      await api('POST', 'reservation', undefined, { invitation, action: 'confirm', choice }, 409);
    const result = (
      await api('POST', 'reservation', undefined, {
        invitation,
        action: 'confirm',
        choice: alternatives[1],
      })
    ).json();
    expect(result).toEqual({
      confirmed: true,
      startsAt: alternatives[1],
      endsAt: '2035-05-06T13:00:00.000Z',
    });
    await api('POST', 'entries/schedule', cookie, { data });
  }, 15000);

  test('prepara lembrete neutro apenas com preferência ativa para o telefone atual', async () => {
    const { cookie } = await newClinic();
    const patient = { name: 'Nome protegido', phone: '+5511000000000', status: 'active' };
    const patientId = (await api('POST', 'entries/patients', cookie, { data: patient })).json().id;
    const data = {
      patientId,
      professionalId: (await api('GET', 'me', cookie)).json().id,
      status: 'scheduled',
      kind: 'individual',
      startsAt: '2035-05-04T12:00:00Z',
      endsAt: '2035-05-04T13:00:00Z',
    };
    const { id } = (await api('POST', 'entries/schedule', cookie, { data })).json();
    const path = 'schedule/' + id + '/reminder';
    await api('POST', path, cookie, { version: 1 }, 403);
    const update = 'entries/patients/' + patientId;
    const accepted = { ...patient, reminderChannel: 'whatsapp' };
    await api('PUT', update, cookie, { version: 1, data: accepted });
    const draft = (await api('POST', path, cookie, { version: 1 })).json();
    expect(draft.phone).toBe(patient.phone);
    expect(draft.message).not.toContain(patient.name);
    expect(draft.message).not.toContain(data.startsAt);
    await api(
      'PUT',
      update,
      cookie,
      { version: 2, data: { ...accepted, phone: '+5511000000001' } },
      400,
    );
    await api('PUT', update, cookie, { version: 2, data: { ...patient, reminderChannel: 'none' } });
    await api('POST', path, cookie, { version: 1 }, 403);
    expect((await api('GET', 'audit', cookie)).body).not.toContain(patient.phone);
  }, 15000);

  test('libera a sala aprovada apenas na janela de teleconsulta e permite revogar', async () => {
    const { cookie, owner } = await newClinic();
    const patientId = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Nome protegido' } })
    ).json().id;
    const room = 'https://meet.google.com/abc-defg-hij';
    for (const delay of [60, 5]) {
      const startsAt = new Date(Date.now() + delay * 60000).toISOString();
      const endsAt = new Date(Date.now() + (delay + 30) * 60000).toISOString();
      const { id } = (
        await api('POST', 'entries/schedule', cookie, {
          data: {
            patientId,
            professionalId: owner,
            status: 'confirmed',
            kind: 'individual',
            startsAt,
            endsAt,
          },
        })
      ).json();
      const path = 'schedule/' + id + '/invitation';
      const input = { action: 'video', version: 1, room };
      await api('POST', path, cookie, { ...input, room: 'https://outra.example.org/x' }, 400);
      const { invitation } = (await api('POST', path, cookie, input)).json();
      const view = { invitation, action: 'view' };
      expect((await api('POST', 'reservation', undefined, view)).json().video.room).toBe(
        delay === 5 ? room : null,
      );
      await api('POST', path, cookie, { action: 'revoke', version: 2 });
      await api('POST', 'reservation', undefined, view, 404);
      expect((await api('GET', 'audit', cookie)).body).not.toContain(room);
    }
  }, 15000);

  test('expira por estação, ignora consultas automáticas e audita uma só vez', async () => {
    const { clinicId, cookie, owner } = await newClinic();
    const second = await login(clinicId, 'titular');
    const secret = cookie.split('=')[1]!;
    const hash = digest(secret);
    const setAge = (minutes: number) =>
      db.query(
        "UPDATE clinic_sessions SET last_activity_at=clock_timestamp()-$2*interval '1 minute' WHERE token_hash=$1",
        [hash, minutes],
      );
    await setAge(14);
    const profile = (await api('GET', 'me', cookie)).json();
    expect(profile.idleMs).toBeLessThanOrEqual(60_000);
    expect(profile.absoluteMs).toBeLessThanOrEqual(28_800_000);
    expect(profile.sessionBinding).toBe(digest('portal:' + secret));
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/clinic/api/session/activity',
          headers: {
            cookie: second,
            'x-healthly-clinic': '1',
            'x-healthly-session': profile.sessionBinding,
          },
        })
      ).statusCode,
    ).toBe(401);
    await api('POST', 'session/activity', cookie, undefined, 204);
    expect((await api('GET', 'me', cookie)).json().idleMs).toBeGreaterThan(890000);
    await setAge(15);
    await Promise.all([
      api('GET', 'me', cookie, undefined, 401),
      api('POST', 'session/activity', cookie, undefined, 401),
      api('POST', 'roles', cookie, {}, 401),
    ]);
    const logs = await db.query(
      "SELECT metadata FROM audit_events WHERE clinic_id=$1 AND action='clinic.session.expired'",
      [clinicId],
    );
    expect(logs.rows).toEqual([{ metadata: { staffId: owner } }]);
    await api('GET', 'me', second);
    await db.query('UPDATE clinic_sessions SET expires_at=clock_timestamp() WHERE clinic_id=$1', [
      clinicId,
    ]);
    await api('POST', 'session/activity', second, undefined, 401);
    expect(
      (await db.query('SELECT 1 FROM clinic_sessions WHERE clinic_id=$1', [clinicId])).rowCount,
    ).toBe(0);
  });

  async function linkedTeam() {
    const { clinicId, cookie } = await newClinic();
    const other = await newClinic();
    const defaults = {
      patients: 'read',
      schedule: 'read',
      records: 'none',
      billing: 'none',
      documents: 'none',
      reports: 'none',
      team: 'none',
    };
    const psychology = {
      name: 'Psicologia',
      permissions: { ...defaults, records: 'write' },
      linkedPatientsOnly: true,
    };
    const role = (await api('POST', 'roles', cookie, psychology)).json<{ id: string }>();
    const person = (
      await api('POST', 'team', cookie, { name: 'Joana', username: 'joana', roleId: role.id })
    ).json<{ id: string; code: string }>();
    const pc2 = await login(clinicId, 'joana', person.code);

    const profile = {
      discipline: 'Nutrição',
      registration: 'CRN fictício',
      specialty: 'Ambulatório',
    };
    const profileUrl = 'team/' + person.id + '/profile';

    return {
      clinicId,
      cookie,
      other,
      defaults,
      psychology,
      role,
      person,
      pc2,
      profile,
      profileUrl,
    };
  }

  test('recepção vê apenas a fila vinculada e não pode gerir sessões ou despesas', async () => {
    const { cookie, pc2, role, person, psychology } = await linkedTeam();
    await api('GET', 'operations', pc2, undefined, 403);
    const patientId = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Pessoa teste' } })
    ).json().id;
    const access = async (version: number, reception: string) =>
      api('PUT', 'roles/' + role.id, cookie, {
        ...psychology,
        version,
        permissions: { ...psychology.permissions, reception },
      });
    await access(1, 'write');
    const input = {
      action: 'create',
      item: { category: 'arrival', title: 'Chegada', detail: 'Agendado', patientId },
    };
    await api('POST', 'operations', pc2, input, 403);
    await api('PUT', 'patients/' + patientId + '/links', cookie, [person.id]);
    const saved = (await api('POST', 'operations', pc2, input)).json();
    await api(
      'POST',
      'operations',
      pc2,
      { action: 'create', item: { category: 'room', title: 'Sala', detail: 'Nova' } },
      403,
    );
    await access(2, 'read');
    const summary = (await api('GET', 'operations', pc2)).json();
    expect(summary.sessions).toEqual([]);
    expect(summary.items).toHaveLength(1);
    await api(
      'POST',
      'operations',
      pc2,
      { action: 'update', ...saved, decision: 'complete', detail: 'Atendido' },
      403,
    );
    await api('PUT', 'patients/' + patientId + '/links', cookie, []);
    expect((await api('GET', 'operations', pc2)).json().items).toHaveLength(0);
  });
  test('cargo exige segundo fator antes de abrir os módulos', async () => {
    const { role, psychology, cookie, pc2 } = await linkedTeam();
    await api('PUT', 'roles/' + role.id, cookie, {
      ...psychology,
      version: 1,
      permissions: { ...psychology.permissions, mfaPolicy: 'required' },
    });
    expect((await api('GET', 'me', pc2)).json().permissions.mfaPolicy).toBe('required');
    await api('GET', 'entries/patients', pc2, undefined, 403);
    await api('POST', 'mfa/disable', pc2, { password }, 403);
    await api('POST', 'mfa/start', pc2, { password });
  });
  test('impacto do cargo detecta convites, desativação, concorrência e preserva o histórico do titular', async () => {
    const { cookie, pc2, person, role, psychology, other, clinicId } = await linkedTeam();
    const base = 'roles/' + role.id;
    const impact = async () => (await api('GET', base + '/impact', cookie)).json();
    for (const route of ['/impact', '/history']) {
      await api('GET', base + route, pc2, undefined, 403);
      await api('GET', base + route, other.cookie, undefined, 404);
    }
    const first = await impact();
    expect(first.accounts).toEqual({ active: 1, pending: 0, inactive: 0 });
    expect(first.staff).toEqual([
      { id: person.id, username: 'joana', name: 'Joana', active: true, pending: false },
    ]);
    const invite = (
      await api('POST', 'team', cookie, {
        name: 'Profissional reservado',
        username: 'pessoa2',
        roleId: role.id,
      })
    ).json();
    const update = {
      ...psychology,
      name: 'Novo nome reservado',
      version: 1,
      linkedPatientsOnly: false,
      permissions: { ...psychology.permissions, research: 'read', records: 'read', team: 'read' },
    };
    const save = (expectedMembership: string, status: number) =>
      api('PUT', base, cookie, { ...update, expectedMembership }, status);
    await save(first.membership, 409);
    const second = await impact();
    expect(second.accounts.pending).toBe(1);
    await api('PUT', 'team/' + invite.id, cookie, { roleId: role.id, active: false });
    await save(second.membership, 409);
    const current = await impact();
    expect(current.accounts).toEqual({ active: 1, pending: 0, inactive: 1 });
    await save(current.membership, 200);
    await save(current.membership, 409);
    await api('GET', 'team', pc2);
    await api('GET', base + '/history', pc2, undefined, 403);
    const history = (await api('GET', base + '/history', cookie)).json();
    expect(history.items).toHaveLength(2);
    expect(history.items[0].change).toMatchObject({
      version: 2,
      renamed: true,
      accounts: current.accounts,
      previous: { permissions: { records: 'write', research: 'none' }, linkedPatientsOnly: true },
      current: { permissions: { records: 'read', research: 'read' }, linkedPatientsOnly: false },
    });
    expect(history.items[1].change.previous).toBeNull();
    expect(
      (await api('GET', base + '/history?before=' + history.items[0].id, cookie)).json().items,
    ).toEqual([history.items[1]]);
    await api('GET', base + '/history?before=-1', cookie, undefined, 400);
    const { rows } = await db.query(
      "SELECT metadata FROM audit_events WHERE clinic_id=$1 AND action='clinic.role.saved'",
      [clinicId],
    );
    expect(JSON.stringify(rows)).not.toMatch(/Joana|reservado|membership/i);
    expect(JSON.stringify(rows)).not.toContain(invite.code);
    expect(JSON.stringify(rows)).not.toContain(person.id);
    const auditLog = (await api('GET', 'audit?resourceId=' + role.id, cookie)).body;
    expect(auditLog).toContain('clinic.role.impact');
    expect(auditLog).toContain('clinic.role.history');
    expect(auditLog).not.toContain('accessChange');
  }, 20000);

  test('protocolos de pesquisa separam permissões, pareceres, versões e clínicas', async () => {
    const { cookie, pc2, role, psychology, other, clinicId } = await linkedTeam();
    const grant = (version: number, research: string) =>
      api('PUT', 'roles/' + role.id, cookie, {
        ...psychology,
        version,
        permissions: {
          ...psychology.permissions,
          research,
          records: 'none',
          patients: 'none',
          schedule: 'none',
        },
      });
    const plan = {
      title: 'Estudo fictício reservado',
      revision: 'v1',
      investigator: 'Pesquisador responsável',
      institution: 'Centro de teste',
      purpose: 'Objetivo reservado',
      dataPlan: 'Minimização e descarte',
      consentPlan: 'TCLE e assentimento',
    };
    const occurredOn = '2025-01-01';
    const first = { action: 'register', occurredOn, requestId: randomUUID(), plan };
    const post = (data: object, status = 200, pc = pc2) =>
      api('POST', 'research', pc, data, status);
    const agenda = 'research/reviews?asOf=2025-03-01&through=2025-03-08';
    await api('GET', agenda, pc2, undefined, 403);
    await api('GET', 'research', pc2, undefined, 403);
    await post(first, 403);
    await grant(1, 'read');
    await post(first, 403);
    await api('GET', 'research', pc2);
    await grant(2, 'write');
    await api('GET', 'care/patients', pc2, undefined, 403);
    await post({ ...first, patientId: randomUUID() }, 400);
    await post(first);
    await post(first);
    await post({ ...first, plan: { ...plan, title: 'Outro estudo' } }, 409);
    const history = 'research?protocolId=' + first.requestId;
    expect((await api('GET', history, other.cookie)).json().items).toEqual([]);
    const change = (action: string, previousId: string) => ({
      action,
      requestId: randomUUID(),
      previousId,
      occurredOn,
    });
    const approval = {
      ...change('approval', first.requestId),
      committee: 'CEP sintético',
      reference: 'Parecer reservado',
      reviewOn: '2025-03-01',
    };
    await post(approval, 404, other.cookie);
    await post({ ...approval, reviewOn: '2024-12-01' }, 400);
    await post({ ...approval, occurredOn: '2024-12-01' }, 400);
    await post({ ...change('suspend', first.requestId), reason: 'Teste' }, 409);
    await post(approval);
    const today = (await api('GET', agenda, pc2)).json();
    expect(today).toEqual({
      totals: { overdue: 0, today: 1, upcoming: 0 },
      items: [
        {
          id: approval.requestId,
          protocolId: first.requestId,
          title: plan.title,
          revision: plan.revision,
          investigator: plan.investigator,
          reviewOn: approval.reviewOn,
          timing: 'today',
        },
      ],
      next: null,
    });
    expect((await api('GET', agenda, other.cookie)).json().items).toEqual([]);
    await post({ ...approval, requestId: randomUUID() }, 409);
    const check = {
      ...change('check', approval.requestId),
      reviewOn: '2025-03-02',
      reason: 'Conferido',
    };
    await post({ ...check, reviewOn: occurredOn }, 400);
    await post(check);
    expect((await api('GET', agenda, pc2)).json().totals).toEqual({
      overdue: 0,
      today: 0,
      upcoming: 1,
    });
    await api('GET', agenda + '&after=invalid', pc2, undefined, 400);
    await api('GET', 'research/reviews?asOf=2025-03-01&through=2025-06-01', pc2, undefined, 400);
    const suspend = { ...change('suspend', check.requestId), reason: 'Revisar escopo' };
    const amend = {
      ...change('amend', suspend.requestId),
      plan: { ...plan, revision: 'v2' },
      reason: 'Mudança de escopo',
    };
    await post({ ...amend, previousId: approval.requestId }, 409);
    await post(suspend);
    expect((await api('GET', agenda, pc2)).json().items).toEqual([]);
    await post({ ...amend, plan }, 400);
    await post(amend);
    const current = (await api('GET', 'research', cookie)).json().items;
    expect(current).toHaveLength(1);
    expect(current[0]).toMatchObject({ status: 'pending', version: 5, plan: amend.plan });
    expect(current[0]).not.toHaveProperty('opinion');
    const rejection = {
      ...change('rejection', amend.requestId),
      committee: 'CEP sintético',
      reference: 'Parecer 02',
      reason: 'Justificativa registrada',
    };
    await post(rejection);
    const close = {
      ...change('close', rejection.requestId),
      reference: 'Relatório final',
      reason: 'Arquivamento',
    };
    await post(close);
    await post({ ...amend, previousId: close.requestId, requestId: randomUUID() }, 409);
    await grant(3, 'read');
    expect((await api('GET', agenda, pc2)).json().items).toEqual([]);
    const reviewsLog = (await api('GET', 'audit', cookie)).body;
    expect(reviewsLog).toContain('clinic.research.reviews');
    expect(reviewsLog).not.toContain(plan.title);
    await post(first, 403);
    const rows = (await api('GET', history, pc2)).json().items;
    expect(rows.map((r: { status: string }) => r.status)).toEqual([
      'closed',
      'rejected',
      'pending',
      'suspended',
      'approved',
      'approved',
      'pending',
    ]);
    expect(
      (await api('GET', history + '&before=' + approval.requestId, pc2)).json().items,
    ).toHaveLength(1);
    const log = (await api('GET', 'audit?resourceId=' + first.requestId, cookie)).body;
    expect(log).toContain('clinic.research.history');
    expect(log).toContain('clinic.research.approval');
    expect(log).not.toContain(plan.title);
    expect(log).not.toContain(approval.reference);
    const stored = await db.query('SELECT ciphertext FROM clinic_research WHERE clinic_id=$1', [
      clinicId,
    ]);
    expect(stored.rows.every((r) => !r.ciphertext.includes(plan.title))).toBe(true);
    await expect(
      db.query('DELETE FROM clinic_research WHERE clinic_id=$1', [clinicId]),
    ).rejects.toThrow();
  }, 20000);

  test('agenda classifica a clínica inteira e pagina datas repetidas sem omitir protocolos', async () => {
    const { clinicId, owner, cookie } = await newClinic();
    const cipher = new ClinicCipher(key);
    const expected: string[] = [];
    const occurredOn = '2024-01-01';
    for (let i = 0; i < 103; i++) {
      const protocolId = randomUUID();
      const reviewOn =
        i === 0 ? '2024-03-02' : i === 1 ? '2024-02-29' : i === 2 ? '2024-03-01' : '2024-02-28';
      const plan = {
        title: 'Estudo ' + i,
        revision: 'v1',
        investigator: 'Equipe',
        institution: 'Centro',
        purpose: 'Exemplo',
        dataPlan: 'Restrito',
        consentPlan: 'Documentado',
      };
      const initial = nextResearch(
        {
          action: 'register',
          requestId: protocolId,
          occurredOn,
          plan,
        },
        'Titular',
      );
      const current = nextResearch(
        {
          action: 'approval',
          requestId: randomUUID(),
          previousId: protocolId,
          occurredOn,
          committee: 'CEP de teste',
          reference: 'Parecer de teste',
          reviewOn,
        },
        'Titular',
        initial,
      );
      const decisionId = current.event.requestId;
      await db.query(
        `INSERT INTO clinic_research(clinic_id,id,protocol_id,previous_id,author_id,ciphertext)
        VALUES ($1,$2,$2,NULL,$3,$4),($1,$5,$2,$2,$3,$6)`,
        [
          clinicId,
          protocolId,
          owner,
          cipher.seal([clinicId, 'research', protocolId, protocolId].join('/'), initial),
          decisionId,
          cipher.seal([clinicId, 'research', protocolId, decisionId].join('/'), current),
        ],
      );
      if (i !== 0) expected.push(reviewOn + '_' + protocolId);
    }
    const path = 'research/reviews?asOf=2024-02-29&through=2024-03-01';
    const seen: string[] = [];
    let after = '';
    for (const size of [50, 50, 2]) {
      const page = (await api('GET', path + after, cookie)).json();
      expect(page.totals).toEqual({ overdue: 100, today: 1, upcoming: 1 });
      expect(page.items).toHaveLength(size);
      for (const row of page.items) seen.push(row.reviewOn + '_' + row.protocolId);
      expect(page.next).toBe(size === 50 ? seen.at(-1) : null);
      after = '&after=' + page.next;
    }
    expect(seen).toEqual(expected.sort());
  }, 30000);

  test('segundo fator vincula a configuração à sessão e impede reuso concorrente', async () => {
    const { clinicId, cookie, owner } = await newClinic();
    const pc = await login(clinicId, 'titular');
    const credentials = { clinicId, username: 'titular', password };
    await api('POST', 'mfa/start', cookie, { password: 'senha errada de teste' }, 403);
    const { secret } = (await api('POST', 'mfa/start', cookie, { password })).json();
    const step = Math.floor(Date.now() / 30000);
    const code = totp(secret, step);
    await api('POST', 'mfa/confirm', pc, { code }, 403);
    const enabled = await api('POST', 'mfa/confirm', cookie, { code });
    const { recoveryCodes } = enabled.json();
    expect(new Set(recoveryCodes).size).toBe(8);
    await api('GET', 'me', cookie, undefined, 401);
    await api('GET', 'me', pc, undefined, 401);
    await api('POST', 'login', undefined, credentials, 401);
    await api('POST', 'login', undefined, { ...credentials, factor: code }, 401);
    const concurrent = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: 'POST',
          url: '/clinic/api/login',
          headers: { 'x-healthly-clinic': '1' },
          payload: { ...credentials, factor: totp(secret, step + 1) },
        }),
      ),
    );
    expect(concurrent.map((r) => r.statusCode).sort()).toEqual([204, 401]);
    const active = String(
      concurrent.find((r) => r.statusCode === 204)!.headers['set-cookie'],
    ).split(';')[0]!;
    const me = await api('GET', 'me', active);
    expect(me.json().mfaEnabled).toBe(true);
    expect(me.body).not.toContain(secret);
    const recovered = await api(
      'POST',
      'login',
      undefined,
      { ...credentials, factor: recoveryCodes[0] },
      204,
    );
    const current = String(recovered.headers['set-cookie']).split(';')[0]!;
    await api('GET', 'me', active, undefined, 401);
    await api('POST', 'login', undefined, { ...credentials, factor: recoveryCodes[0] }, 401);
    const stored = (
      await db.query(
        'SELECT mfa_active,mfa_pending FROM clinic_staff WHERE clinic_id=$1 AND id=$2',
        [clinicId, owner],
      )
    ).rows[0];
    expect(stored.mfa_pending).toBeNull();
    expect(stored.mfa_active.includes(Buffer.from(secret))).toBe(false);
    const trail = (await api('GET', 'audit', current)).body;
    for (const word of ['enabled', 'recovered', 'denied', 'verified'])
      expect(trail).toContain('clinic.mfa.' + word);
    expect(trail).not.toContain(secret);
    expect(trail).not.toContain(recoveryCodes[0]);
    await api('POST', 'mfa/disable', current, { password }, 403);
    await api('POST', 'mfa/disable', current, { password, factor: recoveryCodes[1] });
    await api('GET', 'me', current, undefined, 401);
    await login(clinicId, 'titular');
  }, 30000);
  test('reiniciar senha preserva o fator e a troca invalida os códigos antigos', async () => {
    const { clinicId, cookie, pc2, person } = await linkedTeam();
    const configure = async (session: string, factor?: string) => {
      const { secret } = (await api('POST', 'mfa/start', session, { password, factor })).json();
      return (
        await api('POST', 'mfa/confirm', session, {
          code: totp(secret, Math.floor(Date.now() / 30000)),
        })
      ).json().recoveryCodes;
    };
    const codes = await configure(pc2);
    const { code } = (await api('POST', 'team/' + person.id + '/reset', cookie, {})).json();
    const credentials = { clinicId, username: 'joana', password };
    await api('POST', 'activate', undefined, { ...credentials, code }, 204);
    await api('POST', 'login', undefined, credentials, 401);
    const session = await api(
      'POST',
      'login',
      undefined,
      { ...credentials, factor: codes[0] },
      204,
    );
    const current = String(session.headers['set-cookie']).split(';')[0]!;
    const fresh = await configure(current, codes[1]);
    await api('POST', 'login', undefined, { ...credentials, factor: codes[2] }, 401);
    await api('POST', 'login', undefined, { ...credentials, factor: fresh[0] }, 204);
  }, 30000);
  test('bloqueio de segundo fator persiste após falhas e expira', async () => {
    const { clinicId, cookie } = await newClinic();
    const { secret } = (await api('POST', 'mfa/start', cookie, { password })).json();
    const { recoveryCodes } = (
      await api('POST', 'mfa/confirm', cookie, {
        code: totp(secret, Math.floor(Date.now() / 30000)),
      })
    ).json();
    const credentials = { clinicId, username: 'titular', password };
    for (let i = 0; i < 5; i++) await api('POST', 'login', undefined, credentials, 401);
    const recover = { ...credentials, factor: recoveryCodes[0] };
    await api('POST', 'login', undefined, recover, 401);
    await db.query(
      "UPDATE clinic_staff SET mfa_locked_until=now()-interval '1 minute' WHERE clinic_id=$1",
      [clinicId],
    );
    await api('POST', 'login', undefined, recover, 204);
  }, 30000);

  test('revogar o vínculo corta agenda, documentos, pagamentos e reenvios na sessão aberta', async () => {
    const { cookie, pc2, person, role, psychology } = await linkedTeam();
    await api('PUT', 'roles/' + role.id, cookie, {
      ...psychology,
      version: 1,
      permissions: {
        ...psychology.permissions,
        schedule: 'write',
        documents: 'write',
        billing: 'write',
      },
    });
    const patientId = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Paciente de teste' } })
    ).json().id;
    const links = 'patients/' + patientId + '/links';
    await api('PUT', links, cookie, [person.id]);
    const docs = {
      requestId: randomUUID(),
      data: { patientId, title: 'Documento de teste', type: 'report', content: 'Reservado' },
    };
    const appt = {
      requestId: randomUUID(),
      data: {
        patientId,
        professionalId: person.id,
        startsAt: '2031-01-01T10:00:00Z',
        endsAt: '2031-01-01T11:00:00Z',
        kind: 'individual',
        status: 'scheduled',
      },
    };
    const charge = (
      await api('POST', 'entries/billing', cookie, {
        data: {
          patientId,
          amount: 100,
          description: 'Exemplo',
          dueDate: '2031-01-01',
          status: 'cancelled',
        },
      })
    ).json();
    await api('POST', 'entries/documents', pc2, docs);
    await api('POST', 'entries/schedule', pc2, appt);
    await api('PUT', links, cookie, []);
    for (const [path, body] of [
      ['entries/documents', docs],
      ['entries/schedule', appt],
    ] as const) {
      expect((await api('GET', path, pc2)).json().items).toEqual([]);
      await api('POST', path, pc2, body, 403);
      await api('PUT', path + '/' + body.requestId, pc2, { version: 1, data: body.data }, 403);
      expect((await api('GET', path, cookie)).json().items).toHaveLength(1);
    }
    await api(
      'POST',
      'entries/payments',
      pc2,
      { data: { chargeId: charge.id, amount: 101, method: 'pix', paidAt: '2031-01-01T10:00:00Z' } },
      403,
    );
    await api('PUT', links, cookie, [person.id]);
    expect((await api('GET', 'entries/documents', pc2)).json().items).toHaveLength(1);
    expect((await api('GET', 'entries/schedule', pc2)).json().items).toHaveLength(1);
  }, 20000);

  test('indicadores da agenda exigem ambos os módulos e só contam o escopo autorizado', async () => {
    const { cookie, pc2, person, role, psychology, other } = await linkedTeam();
    const path = 'reports/attendance?from=2030-02-01T03:00:00Z&to=2030-03-01T03:00:00Z';
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Paciente confidencial' } })
    ).json().id;
    const links = 'patients/' + patient + '/links';
    await api('PUT', links, cookie, [person.id]);
    const owner = (await api('GET', 'me', cookie)).json().id;
    const add = async (day: string, status: string, professionalId = person.id) =>
      api('POST', 'entries/schedule', cookie, {
        data: {
          patientId: patient,
          professionalId,
          startsAt: day + 'T03:00:00Z',
          endsAt: day + 'T04:00:00Z',
          kind: 'individual',
          status,
        },
      });
    await add('2030-02-01', 'completed');
    await add('2030-02-02', 'no_show');
    await add('2030-02-03', 'cancelled', owner);
    await add('2030-03-01', 'confirmed');
    expect((await api('GET', path, other.cookie)).json().items).toEqual([]);
    expect((await api('GET', path, cookie)).json().items).toHaveLength(3);
    await api('GET', path, pc2, undefined, 403);
    const change = async (version: number, schedule: string) =>
      api('PUT', 'roles/' + role.id, cookie, {
        ...psychology,
        version,
        permissions: { ...psychology.permissions, schedule, reports: 'read' },
      });
    await change(1, 'read');
    const response = await api('GET', path, pc2);
    expect(response.json().items).toHaveLength(2);
    expect(response.body).not.toContain(patient);
    expect(response.body).not.toContain('Paciente confidencial');
    expect(response.body).not.toContain('cancelled');
    expect(response.body).not.toContain('confirmed');
    await api('PUT', links, cookie, []);
    expect((await api('GET', path, pc2)).json().items).toEqual([]);
    await change(2, 'none');
    await api('GET', path, pc2, undefined, 403);
    await api('GET', path.replace('2030-03', '2032-03'), cookie, undefined, 400);
    expect((await api('GET', 'audit', cookie)).body).toContain('clinic.attendance.viewed');
  }, 20000);
  test('resumo clínico separa listas, controla versões e respeita a equipe vinculada', async () => {
    const { clinicId, cookie, pc2, person, other, role, psychology } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Paciente de teste' } })
    ).json().id;
    const path = 'patients/' + patient + '/care-summary';
    const current = path + '?kind=allergies';
    const links = 'patients/' + patient + '/links';
    const owner = (await api('GET', 'me', cookie)).json().id;
    const data = {
      requestId: randomUUID(),
      previousId: null,
      kind: 'allergies',
      status: 'reported',
      source: 'Entrevista',
      review: 'Descrição confidencial',
      items: [
        {
          substance: 'Substância de teste',
          reaction: 'Exemplo',
          when: 'Data desconhecida',
          severity: 'unknown',
          certainty: 'suspected',
        },
      ],
    };
    await api('POST', path, pc2, data, 403);
    await api('PUT', links, cookie, [owner, person.id]);
    expect((await api('GET', current, pc2)).json().entry).toBeNull();
    await api('POST', path, pc2, { ...data, status: 'none' }, 400);
    await api('POST', path, pc2, { ...data, items: [] }, 400);
    await api('POST', path, pc2, data);
    await api('POST', path, pc2, data);
    await api('POST', path, pc2, { ...data, source: 'Outra origem' }, 409);
    await api('GET', current, other.cookie, undefined, 403);
    const update = {
      ...data,
      requestId: randomUUID(),
      previousId: data.requestId,
      status: 'unknown',
      items: [],
      review: 'Revisão posterior',
    };
    await api('POST', path, cookie, update);
    await api('POST', path, pc2, { ...update, requestId: randomUUID() }, 409);
    expect((await api('GET', current, pc2)).json().entry).toMatchObject({
      status: 'unknown',
      version: 2,
    });
    const old = (await api('GET', current + '&id=' + data.requestId, cookie)).json().entry;
    expect(old.items).toEqual(data.items);
    expect(old).not.toHaveProperty('requestHash');
    const meds = {
      ...data,
      requestId: randomUUID(),
      kind: 'medications',
      items: [{ name: 'Exemplo', regimen: 'Não informado', use: 'uncertain' }],
    };
    await api('POST', path, cookie, meds);
    await api('GET', current + '&id=' + meds.requestId, pc2, undefined, 404);
    await api('PUT', 'roles/' + role.id, cookie, {
      ...psychology,
      version: 1,
      permissions: { ...psychology.permissions, records: 'read' },
    });
    await api('GET', current, pc2);
    const compare = path + '/comparison?kind=allergies';
    const pair = (await api('GET', compare, pc2)).json();
    expect(pair).toMatchObject({
      entry: { id: update.requestId },
      previous: old,
      changes: { added: [], removed: [0], unchanged: 0, statusChanged: true },
    });
    expect(JSON.stringify(pair)).not.toContain('requestHash');
    expect((await api('GET', compare + '&id=' + data.requestId, pc2)).json()).toEqual({
      entry: old,
      previous: null,
      changes: null,
    });
    await api('GET', compare, other.cookie, undefined, 403);
    await api('GET', compare + '&id=' + meds.requestId, pc2, undefined, 404);
    await api('POST', path, pc2, data, 403);
    await api('PUT', links, cookie, [owner]);
    await api('GET', compare, pc2, undefined, 403);
    const trail = (await api('GET', 'audit', cookie)).body;
    expect(trail).toContain('clinic.summary.reviewed');
    expect(trail).toContain('clinic.summary.compared');
    expect(trail).not.toContain(data.review);
    const stored = (
      await db.query('SELECT ciphertext FROM clinic_care_summary WHERE clinic_id=$1 AND id=$2', [
        clinicId,
        data.requestId,
      ])
    ).rows[0];
    expect(stored.ciphertext.includes(Buffer.from(data.review))).toBe(false);
    await expect(
      db.query('DELETE FROM clinic_care_summary WHERE clinic_id=$1', [clinicId]),
    ).rejects.toThrow();
  }, 20000);

  test('consentimentos vinculam a revogação à concessão do paciente e protegem o histórico', async () => {
    const { cookie, pc2, person, other } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Paciente fictício' } })
    ).json().id;
    const path = 'patients/' + patient + '/consents';
    const links = 'patients/' + patient + '/links';
    const owner = (await api('GET', 'me', cookie)).json().id;
    const grant = {
      action: 'grant',
      requestId: randomUUID(),
      scope: 'Somente laudo inicial',
      purpose: 'sharing',
      recipient: 'Laboratório teste',
      evidence: 'Termo ABC',
      representative: { name: 'Responsável exemplo', authority: 'Tutela' },
      decidedOn: '2024-01-01',
      expiresOn: '2024-02-01',
    };
    await api('POST', path, pc2, grant, 403);
    await api('PUT', links, cookie, [owner, person.id]);
    for (const invalid of [
      { recipient: '' },
      { representative: { name: 'Responsável' } },
      { expiresOn: '2023-12-31' },
      { action: 'decline' },
    ])
      await api('POST', path, pc2, { ...grant, ...invalid }, 400);
    await api('POST', 'patients/' + patient.toUpperCase() + '/consents', pc2, {
      ...grant,
      requestId: grant.requestId.toUpperCase(),
    });
    await api('POST', path, pc2, grant);
    await api('POST', path, pc2, { ...grant, scope: 'Outro laudo' }, 409);
    await api('GET', path, other.cookie, undefined, 403);
    const decline = { ...grant, action: 'decline', expiresOn: null, requestId: randomUUID() };
    await api('POST', path, pc2, decline);
    const cancel = {
      action: 'revoke',
      requestId: randomUUID(),
      representative: null,
      revokes: grant.requestId,
      decidedOn: '2024-01-02',
      evidence: 'Protocolo B',
    };
    await api('POST', path, cookie, { ...cancel, revokes: decline.requestId }, 409);
    await api('POST', path, cookie, { ...cancel, decidedOn: '2023-01-01' }, 409);
    const attempts = await Promise.all(
      [cookie, pc2].map((session) =>
        app.inject({
          method: 'POST',
          url: '/clinic/api/' + path,
          headers: { cookie: session, 'x-healthly-clinic': '1' },
          payload: { ...cancel, requestId: randomUUID() },
        }),
      ),
    );
    expect(attempts.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    await expect(
      db.query('DELETE FROM clinic_consents WHERE id=$1', [grant.requestId]),
    ).rejects.toThrow();
    const result = await api('GET', path, pc2);
    expect(result.json().items).toHaveLength(3);
    expect(result.body).not.toContain('requestHash');
    const logs = (await api('GET', 'audit', cookie)).body;
    expect(logs).toContain('clinic.consent.revoke');
    for (const field of [grant.scope, grant.evidence, grant.representative.name])
      expect(logs).not.toContain(field);
    await api('PUT', links, cookie, [owner]);
    await api('GET', path, pc2, undefined, 403);
  }, 20000);

  test('comparação auditada só considera o par válido do paciente e o vínculo vigente', async () => {
    const { cookie, pc2, person, other } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Pessoa fictícia' } })
    ).json().id;
    const path = 'patients/' + patient + '/observations';
    const links = 'patients/' + patient + '/links';
    await api('PUT', links, cookie, [person.id]);
    async function measure(observedOn: string, value: string, extra: Record<string, string> = {}) {
      const requestId = randomUUID();
      await api('POST', path, pc2, {
        requestId,
        action: 'measure',
        indicator: 'Indicador reservado',
        method: 'Método fictício',
        unit: 'kg',
        context: 'Contexto confidencial',
        observedOn,
        value,
        ...extra,
      });
      return requestId;
    }
    const first = await measure('2024-01-02', '1.000001');
    const last = await measure('2024-03-01', '1');
    const pair = (a: string, b: string) => path + '/comparison?first=' + a + '&last=' + b;
    const target = pair(first, last);
    expect((await api('GET', target, pc2)).json()).toEqual({
      first,
      last,
      delta: '-0.000001',
      unit: 'kg',
    });
    await api('GET', target, other.cookie, undefined, 403);
    for (const wrong of [
      first,
      await measure('2024-01-02', '2'),
      await measure('2024-02-02', '2', { method: 'Outra fonte' }),
      await measure('2024-02-02', '2', { unit: 'g' }),
      await measure('2024-02-02', '2', { indicator: 'Outro indicador' }),
    ])
      await api('GET', pair(first, wrong), pc2, undefined, 400);
    await api('GET', pair(last, first), pc2, undefined, 400);
    await api('GET', pair(first, randomUUID()), pc2, undefined, 404);
    await api('POST', path, pc2, {
      action: 'void',
      requestId: randomUUID(),
      voids: last,
      reason: 'Erro de teste',
    });
    await api('GET', target, pc2, undefined, 404);
    await api('PUT', links, cookie, []);
    await api('GET', target, pc2, undefined, 403);
    const trail = (await api('GET', 'audit', cookie)).body;
    expect(trail).toContain('clinic.observation.compared');
    expect(trail).not.toContain('Indicador reservado');
  }, 20000);

  test('medidas são isoladas, auditadas e invalidadas somente pelo autor', async () => {
    const { cookie, pc2, person, other } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Paciente fictício' } })
    ).json().id;
    const path = 'patients/' + patient + '/observations';
    const links = 'patients/' + patient + '/links';
    const owner = (await api('GET', 'me', cookie)).json().id;
    const item = {
      action: 'measure',
      requestId: randomUUID(),
      indicator: 'Medida sintética',
      method: 'Versão teste',
      unit: 'kg',
      value: '0.005',
      observedOn: '2020-02-29',
      context: 'Exemplo confidencial',
    };
    await api('POST', path, pc2, item, 403);
    await api('PUT', links, cookie, [owner, person.id]);
    await api('POST', path, pc2, { ...item, value: '1e4' }, 400);
    await api('POST', path, pc2, { ...item, observedOn: '2023-02-29' }, 400);
    await api('POST', path, pc2, item);
    await api('POST', path, pc2, item);
    await api('POST', path, pc2, { ...item, value: '0' }, 409);
    await api('GET', path, other.cookie, undefined, 403);
    const items = (await api('GET', path, cookie)).json().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ own: false, value: item.value, context: item.context });
    expect(items[0]).not.toHaveProperty('requestHash');
    const cancel = {
      action: 'void',
      requestId: randomUUID(),
      voids: item.requestId,
      reason: 'Erro na digitação',
    };
    await api('POST', path, cookie, cancel, 404);
    await api('POST', path, pc2, cancel);
    await api('POST', path, pc2, { ...cancel, requestId: randomUUID() }, 409);
    await api(
      'POST',
      path,
      pc2,
      { ...cancel, requestId: randomUUID(), voids: cancel.requestId },
      404,
    );
    expect((await api('GET', path + '?before=' + cancel.requestId, pc2)).json().items).toHaveLength(
      1,
    );
    const trail = await api('GET', 'audit', cookie);
    expect(trail.body).toContain('clinic.observation.void');
    expect(trail.body).not.toContain(item.context);
    await api('PUT', links, cookie, [owner]);
    await api('GET', path, pc2, undefined, 403);
  }, 20000);

  test('encaminhamento exige aceite do responsável atual e resposta para concluir', async () => {
    const { cookie, pc2, person } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Paciente exemplo' } })
    ).json().id;
    const owner = (await api('GET', 'me', cookie)).json().id;
    const path = 'patients/' + patient + '/follow-ups';
    await api('PUT', 'patients/' + patient + '/links', cookie, [owner, person.id]);
    const task = {
      action: 'create',
      kind: 'referral',
      requestId: randomUUID(),
      assigneeId: person.id,
      description: 'Avaliação sintética',
      dueDate: '2027-02-02',
    };
    await api('POST', path, cookie, task, 400);
    const destination = 'Serviço de referência';
    await api('POST', path, cookie, { ...task, destination, kind: 'exam' }, 400);
    await api('POST', path, cookie, { ...task, destination });
    const accept = {
      action: 'accept',
      previousId: task.requestId,
      requestId: randomUUID(),
      progress: 'Assumo o caso',
    };
    await api('POST', path, cookie, accept, 403);
    await api('POST', path, pc2, accept);
    await api('POST', path, pc2, accept);
    await api(
      'POST',
      path,
      pc2,
      { ...accept, requestId: randomUUID(), previousId: accept.requestId },
      400,
    );
    const update = {
      action: 'update',
      previousId: accept.requestId,
      requestId: randomUUID(),
      assigneeId: owner,
      dueDate: task.dueDate,
      progress: 'Mudança de equipe',
    };
    await api('POST', path, cookie, update);
    const queue = 'care/follow-ups?patientId=' + patient;
    expect((await api('GET', queue, pc2)).json().items[0]).toMatchObject({
      version: 3,
      accepted: false,
      destination,
    });
    const done = {
      action: 'done',
      previousId: update.requestId,
      requestId: randomUUID(),
      progress: 'Devolutiva recebida',
      reply: { source: 'Serviço externo', receivedOn: '2025-01-02', continuity: 'Rever plano' },
    };
    await api('POST', path, cookie, done, 400);
    const again = { ...accept, requestId: randomUUID(), previousId: update.requestId };
    await api('POST', path, cookie, again);
    done.previousId = again.requestId;
    await api('POST', path, cookie, { ...done, reply: undefined }, 400);
    await api(
      'POST',
      path,
      cookie,
      { ...done, reply: { ...done.reply, receivedOn: '2999-01-01' } },
      400,
    );
    await api('POST', path, pc2, done, 403);
    await api('POST', path, cookie, done);
    expect((await api('GET', queue + '&state=closed', pc2)).json().items[0]).toMatchObject({
      version: 5,
      accepted: true,
      destination,
      reply: done.reply,
    });
    const audit = (await api('GET', 'audit', cookie)).body;
    expect(audit).toContain('clinic.followup.accept');
    expect(audit).not.toContain(destination);
    expect(audit).not.toContain(done.reply.continuity);
  }, 20000);

  test('exame mantém o retorno aberto até revisão e comunicação do responsável', async () => {
    const { cookie, pc2, person } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Paciente exemplo' } })
    ).json().id;
    const owner = (await api('GET', 'me', cookie)).json().id;
    const path = 'patients/' + patient + '/follow-ups';
    await api('PUT', 'patients/' + patient + '/links', cookie, [owner, person.id]);
    const [start, received, reviewed, corrected, rechecked, attempted, closed] = JSON.parse(
      readFileSync(new URL('./fixtures/exam-v3.json', import.meta.url), 'utf8'),
    );
    const create = { ...start.input, assigneeId: person.id };
    const receive = received.input,
      review = reviewed.input,
      done = closed.input;
    await api('POST', path, cookie, { ...create, requestedOn: undefined }, 400);
    await api('POST', path, cookie, { ...create, kind: 'return' }, 400);
    await api('POST', path, cookie, create);
    await api('POST', path, pc2, { ...review, previousId: create.requestId }, 400);
    await api(
      'POST',
      path,
      pc2,
      { ...done, previousId: create.requestId, communication: undefined },
      400,
    );
    await api('POST', path, cookie, receive, 403);
    await api(
      'POST',
      path,
      pc2,
      { ...receive, result: { ...receive.result, receivedOn: '2024-12-28' } },
      400,
    );
    await api('POST', path, pc2, receive);
    await api('POST', path, pc2, receive);
    await api(
      'POST',
      path,
      pc2,
      { ...receive, previousId: receive.requestId, requestId: randomUUID() },
      400,
    );
    await api('POST', path, cookie, review, 403);
    await api('POST', path, pc2, { ...review, reviewedOn: '2024-12-29' }, 400);
    await api('POST', path, pc2, review);
    await api('POST', path, cookie, corrected.input, 403);
    await api('POST', path, pc2, corrected.input);
    await api('POST', path, pc2, { ...done, previousId: corrected.input.requestId }, 400);
    const attempt = attempted.input;
    await api('POST', path, pc2, { ...attempt, previousId: corrected.input.requestId }, 400);
    await api('POST', path, pc2, rechecked.input);
    await api('POST', path, cookie, attempt, 403);
    await api(
      'POST',
      path,
      pc2,
      { ...attempt, attempt: { ...attempt.attempt, nextOn: '2024-12-31' } },
      400,
    );
    await api('POST', path, pc2, attempt);
    await api('POST', path, pc2, attempt);
    const again = {
      ...attempt,
      requestId: randomUUID(),
      previousId: attempt.requestId,
      attempt: { ...attempt.attempt, attemptedOn: '2025-01-02' },
    };
    await api('POST', path, pc2, again);
    await api('POST', path, pc2, { ...done, previousId: again.requestId }, 400);
    done.communication.communicatedOn = '2025-01-02';
    const transfer = {
      action: 'update',
      requestId: randomUUID(),
      previousId: again.requestId,
      progress: 'Transferência de equipe',
      dueDate: create.dueDate,
      assigneeId: owner,
    };
    await api('POST', path, cookie, transfer);
    await api('POST', path, pc2, done, 409);
    done.previousId = transfer.requestId;
    await api('POST', path, pc2, done, 403);
    await api(
      'POST',
      path,
      cookie,
      { ...done, communication: { ...done.communication, communicatedOn: '2024-12-30' } },
      400,
    );
    await api('POST', path, cookie, done);
    const queue = 'care/follow-ups?patientId=' + patient;
    expect((await api('GET', queue, pc2)).json().items).toEqual([]);
    const [item] = (await api('GET', queue + '&state=closed', pc2)).json().items;
    expect(item).toMatchObject({
      version: 9,
      author: 'Titular',
      exam: {
        attemptCount: 2,
        attemptedBy: 'Joana',
        attempt: again.attempt,
        result: corrected.input.result,
        review: { reviewer: 'Joana', plan: rechecked.input.progress },
        communication: done.communication,
      },
    });
    const audit = (await api('GET', 'audit', cookie)).body;
    expect(audit).toContain('clinic.followup.attempt');
    expect(audit).not.toContain(attempt.attempt.escalatedTo);
    expect(audit).toContain('clinic.followup.review');
    expect(audit).toContain('clinic.followup.receive');
    expect(audit).not.toContain(receive.result.reference);
    expect(audit).not.toContain(review.progress);
  }, 20000);

  test('grupo mantém prontuários individuais separados e exige todos os vínculos na consulta e no reenvio', async () => {
    const { cookie, pc2, person, other, role, psychology } = await linkedTeam();
    const owner = (await api('GET', 'me', cookie)).json().id;
    const patient = async (name: string) =>
      (await api('POST', 'entries/patients', cookie, { data: { name } })).json().id;
    const first = await patient('Primeira pessoa'),
      second = await patient('Segunda pessoa');
    const links = (id: string, users: string[]) =>
      api('PUT', 'patients/' + id + '/links', cookie, users);
    await links(first, [owner, person.id]);
    await links(second, [owner]);
    const path = 'care/groups';
    const input = {
      requestId: randomUUID(),
      heldOn: '2025-02-01',
      duration: 50,
      series: 'Grupo sintético',
      objective: 'Objetivo da equipe',
      intervention: 'Intervenção coletiva',
      plan: 'Continuidade combinada',
      participants: [
        { patientId: first, note: 'Evolução exclusiva alfa' },
        { patientId: second, note: 'Evolução exclusiva beta' },
      ],
    };
    const records = (id: string) => api('GET', 'patients/' + id + '/encounters', cookie);
    await api('POST', path, pc2, input, 403);
    await api('POST', path, other.cookie, input, 403);
    expect((await records(first)).json().items).toEqual([]);
    await links(second, [owner, person.id]);
    await api(
      'POST',
      path,
      pc2,
      { ...input, participants: [input.participants[0], input.participants[0]] },
      400,
    );
    await api('POST', path, pc2, { ...input, heldOn: '2999-01-01' }, 400);
    await api('POST', path, pc2, input);
    await api('POST', path, pc2, input);
    await api('POST', path, pc2, { ...input, plan: 'Plano diferente' }, 409);
    // The ID collision happens after both individual entries have been staged.
    await api('POST', path, cookie, input, 409);
    const a = await records(first);
    const b = await records(second);
    expect(a.json().items).toHaveLength(1);
    expect(b.json().items).toHaveLength(1);
    expect(a.body).toContain('exclusiva alfa');
    expect(b.body).toContain('exclusiva beta');
    for (const text of [
      'exclusiva beta',
      second,
      input.series,
      input.intervention,
      input.requestId,
    ])
      expect(a.body).not.toContain(text);
    expect(b.body).not.toContain('exclusiva alfa');
    const collective = await api('GET', path, pc2);
    expect(collective.json().items[0].members).toHaveLength(2);
    expect(collective.body).toContain(input.intervention);
    expect(collective.body).not.toContain('exclusiva');
    expect(collective.body).not.toContain('requestHash');
    const stored = await db.query('SELECT ciphertext FROM clinic_group_sessions WHERE id=$1', [
      input.requestId,
    ]);
    expect(stored.rows[0].ciphertext.includes(Buffer.from(input.intervention))).toBe(false);
    await expect(
      db.query('DELETE FROM clinic_group_sessions WHERE id=$1', [input.requestId]),
    ).rejects.toThrow();
    for (const session of [cookie, other.cookie])
      expect((await api('GET', path, session)).json().items).toEqual([]);
    const amendments = path + '/' + input.requestId + '/amendments';
    const amendment = {
      requestId: randomUUID(),
      expectedVersion: 0,
      reason: 'Correção de duração',
      body: 'Duração corrigida para 45 minutos.',
    };
    for (const session of [cookie, other.cookie]) {
      await api('GET', amendments, session, undefined, 404);
      await api('POST', amendments, session, amendment, 404);
    }
    await api('POST', amendments, pc2, { ...amendment, expectedVersion: 3 }, 409);
    await api('POST', amendments, pc2, { ...amendment, author: 'Outro' }, 400);
    const send = (payload: object) =>
      app.inject({
        method: 'POST',
        url: '/clinic/api/' + amendments,
        headers: { cookie: pc2, 'x-healthly-clinic': '1' },
        payload,
      });
    const race = await Promise.all([
      send(amendment),
      send({ ...amendment, requestId: randomUUID() }),
    ]);
    expect(race.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    amendment.requestId = race.find((r) => r.statusCode === 200)!.json().id;
    await api('POST', amendments, pc2, { ...amendment, body: 'Outro conteúdo' }, 409);
    await api('POST', amendments, pc2, {
      ...amendment,
      requestId: randomUUID(),
      expectedVersion: 1,
    });
    expect((await api('POST', amendments, pc2, amendment)).json().version).toBe(1);
    expect((await api('GET', path, pc2)).json().items[0].revision).toBe(2);
    const history = await api('GET', amendments + '?before=2', pc2);
    expect(history.json().items).toEqual([
      expect.objectContaining({ version: 1, body: amendment.body, reason: amendment.reason }),
    ]);
    expect(history.body).not.toContain('requestHash');
    expect((await records(first)).body).not.toContain(amendment.body);
    const encrypted = await db.query('SELECT ciphertext FROM clinic_group_amendments WHERE id=$1', [
      amendment.requestId,
    ]);
    expect(encrypted.rows[0].ciphertext.includes(Buffer.from(amendment.body))).toBe(false);
    await expect(
      db.query('DELETE FROM clinic_group_amendments WHERE id=$1', [amendment.requestId]),
    ).rejects.toThrow();
    await links(second, [owner]);
    await api('GET', amendments, pc2, undefined, 403);
    await api('POST', amendments, pc2, amendment, 403);
    expect((await api('GET', path, pc2)).json().items).toEqual([]);
    await api('POST', path, pc2, input, 403);
    await links(second, [owner, person.id]);
    await api('PUT', 'roles/' + role.id, cookie, {
      ...psychology,
      version: 1,
      permissions: { ...psychology.permissions, records: 'read' },
    });
    expect((await api('GET', path, pc2)).json().items).toHaveLength(1);
    await api('POST', path, pc2, { ...input, requestId: randomUUID() }, 403);
    const trail = (await api('GET', 'audit', cookie)).body;
    expect((await api('GET', amendments, pc2)).json().items).toHaveLength(2);
    await api('POST', amendments, pc2, amendment, 403);
    expect(trail).toContain('clinic.group.amended');
    expect(trail).toContain('clinic.group.amendment_replayed');
    expect(trail).not.toContain(amendment.reason);
    expect(trail).not.toContain(amendment.body);
    expect(trail).toContain('clinic.group.created');
    expect(trail).toContain('clinic.group.replayed');
    expect(trail).not.toContain(input.series);
    expect(trail).not.toContain('exclusiva');
  }, 20000);

  test('metas exigem revisão do responsável, mantêm o histórico e distinguem encerramento de progresso', async () => {
    const { cookie, pc2, person, other } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Paciente exemplo' } })
    ).json().id;
    const owner = (await api('GET', 'me', cookie)).json().id;
    const path = 'patients/' + patient + '/follow-ups';
    const queue = 'care/follow-ups?patientId=' + patient;
    const [start, first, change, end] = JSON.parse(
      readFileSync(new URL('./fixtures/goal-v3.json', import.meta.url), 'utf8'),
    );
    const create = { ...start.input, assigneeId: person.id };
    const assess = first.input,
      update = { ...change.input, assigneeId: owner },
      done = end.input;
    await api('POST', path, pc2, create, 403);
    await api('PUT', 'patients/' + patient + '/links', cookie, [owner, person.id]);
    await api('POST', path, cookie, { ...create, goal: undefined }, 400);
    await api('POST', path, cookie, { ...create, kind: 'other' }, 400);
    await api('POST', path, cookie, { ...create, dueDate: '2024-10-25' }, 400);
    await api('POST', path, cookie, create);
    await api('POST', path, cookie, assess, 403);
    await api('GET', queue, other.cookie, undefined, 403);
    await api('POST', path, pc2, { ...assess, dueDate: '2024-11-15' }, 400);
    await api('POST', path, pc2, { ...assess, assessment: done.assessment }, 400);
    await api('POST', path, pc2, assess);
    await api('POST', path, pc2, assess);
    await api('POST', path, pc2, { ...assess, requestId: randomUUID() }, 409);
    await api('POST', path, cookie, { ...update, dueDate: '2024-11-10' }, 400);
    await api('POST', path, cookie, update);
    const current = (await api('GET', queue, pc2)).json().items[0];
    expect(current).toMatchObject({
      version: 3,
      goal: create.goal,
      reviewCount: 1,
      assessment: assess.assessment,
      nextSteps: assess.progress,
      reviewer: 'Joana',
      assigneeId: owner,
    });
    await api('POST', path, pc2, done, 403);
    await api('POST', path, cookie, { ...done, assessment: undefined }, 400);
    await api('POST', path, cookie, { ...done, assessment: assess.assessment }, 400);
    await api('POST', path, cookie, done);
    const closed = (await api('GET', queue + '&state=closed', pc2)).json().items[0];
    expect(closed).toMatchObject({
      reviewCount: 2,
      reviewer: 'Titular',
      assessment: done.assessment,
    });
    expect(
      (await api('GET', queue + '&taskId=' + create.requestId, pc2)).json().items,
    ).toHaveLength(4);
    const audit = (await api('GET', 'audit', cookie)).body;
    expect(audit).toContain('clinic.followup.assess');
    for (const text of [create.goal.priority, assess.assessment.observed, done.progress])
      expect(audit).not.toContain(text);
  }, 20000);

  test('pendências compartilhadas exigem vínculo, responsável válido e versão atual', async () => {
    const { cookie, other, pc2, person, role, psychology } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Pessoa de teste' } })
    ).json().id;
    const owner = (await api('GET', 'me', cookie)).json().id;
    const path = 'patients/' + patient + '/follow-ups';
    const links = 'patients/' + patient + '/links';
    const queue = 'care/follow-ups';
    const team = 'patients/' + patient + '/follow-up-team';
    const task = {
      action: 'create',
      kind: 'other',
      requestId: randomUUID(),
      description: 'Conferir resultado sintético',
      assigneeId: person.id,
      dueDate: '2030-03-08',
    };
    await api('POST', path, pc2, task, 403);
    await api('PUT', links, cookie, [owner, person.id]);
    expect((await api('GET', team, pc2)).json()).toHaveLength(2);
    await api('POST', path, cookie, { ...task, assigneeId: other.owner }, 400);
    await api('POST', path, cookie, { ...task, dueDate: '2030-02-30' }, 400);
    await api('POST', path, cookie, task);
    await api('POST', path, cookie, task);
    await api('POST', path, cookie, { ...task, description: 'Outra descrição' }, 409);
    expect((await api('GET', queue + '?mine=true', cookie)).json().items).toEqual([]);
    const filtered = async (params: string) =>
      (await api('GET', queue + '?' + params, cookie)).json().items;
    expect(await filtered('dueFrom=2030-03-08&dueTo=2030-03-08')).toHaveLength(1);
    expect(await filtered('dueFrom=2030-03-09')).toEqual([]);
    expect(await filtered('dueTo=2030-03-07')).toEqual([]);
    expect(await filtered('unavailable=true')).toEqual([]);
    for (const invalid of [
      'dueFrom=2030-02-30',
      'dueTo=0000-01-01',
      'dueFrom=2030-03-09&dueTo=2030-03-08',
      'unavailable=true&state=closed',
      'patientId=' + patient + '&taskId=' + task.requestId + '&dueTo=2030-03-08',
    ]) {
      await api('GET', queue + '?' + invalid, cookie, undefined, 400);
    }
    const tasks = (await api('GET', queue + '?mine=true', pc2)).json().items;
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      version: 1,
      description: task.description,
      available: true,
      patientId: patient,
      dueDate: task.dueDate,
    });
    expect((await api('GET', queue, other.cookie)).json().items).toEqual([]);
    await api('GET', queue + '?patientId=' + patient, other.cookie, undefined, 403);
    const done = {
      action: 'done',
      previousId: task.requestId,
      requestId: randomUUID(),
      progress: 'Resultado discutido',
    };
    await api('POST', path, cookie, done, 403);
    await api('PUT', links, cookie, [owner]);
    expect((await api('GET', queue, pc2)).json().items).toEqual([]);
    expect((await api('GET', queue, cookie)).json().items[0].available).toBe(false);
    expect(await filtered('unavailable=true&dueTo=2030-03-08')).toHaveLength(1);
    expect((await api('GET', queue + '?unavailable=true', pc2)).json().items).toEqual([]);
    expect(await filtered('unavailable=true&dueTo=2030-03-07')).toEqual([]);
    await api('POST', path, pc2, done, 403);
    const update = {
      action: 'update',
      previousId: task.requestId,
      requestId: randomUUID(),
      progress: 'Transferido para outro profissional',
      dueDate: '2030-03-02',
      assigneeId: owner,
    };
    await api('POST', path, cookie, update);
    await api('POST', path, cookie, { ...update, requestId: randomUUID() }, 409);
    expect(await filtered('unavailable=true')).toEqual([]);
    expect(await filtered('dueFrom=2030-03-08')).toEqual([]);
    await api('POST', path, cookie, { ...done, previousId: update.requestId });
    await api(
      'POST',
      path,
      cookie,
      { ...update, requestId: randomUUID(), previousId: done.requestId },
      409,
    );
    expect((await api('GET', queue, cookie)).json().items).toEqual([]);
    expect((await api('GET', queue + '?state=closed', cookie)).json().items[0]).toMatchObject({
      version: 3,
      state: 'done',
    });
    const history = queue + '?patientId=' + patient + '&taskId=' + task.requestId;
    expect((await api('GET', history, cookie)).json().items).toHaveLength(3);
    await api('GET', history, pc2, undefined, 403);
    await api('PUT', links, cookie, [owner, person.id]);
    await api('PUT', 'roles/' + role.id, cookie, {
      ...psychology,
      permissions: { ...psychology.permissions, records: 'read' },
      version: 1,
    });
    await api('GET', history, pc2);
    await api('POST', path, pc2, { ...task, requestId: randomUUID() }, 403);
    await api('POST', path, cookie, { ...task, requestId: randomUUID() }, 400);
    const raw = await db.query<{ ciphertext: Buffer }>(
      'SELECT ciphertext FROM clinic_follow_ups WHERE clinic_id=$1 AND id=$2',
      [(await api('GET', 'me', cookie)).json().clinicId, task.requestId],
    );
    expect(raw.rows[0]!.ciphertext.includes(Buffer.from(task.description))).toBe(false);
    await expect(
      db.query('DELETE FROM clinic_follow_ups WHERE id=$1', [task.requestId]),
    ).rejects.toMatchObject({ code: '23514' });
    const trail = await api('GET', 'audit', cookie);
    expect(trail.body).toContain('clinic.followup.done');
    expect(trail.body).not.toContain(task.description);
  }, 20000);

  test('categorias de enfermagem restringem modelos e preservam o perfil do autor no histórico', async () => {
    const { cookie, pc2, person, profileUrl } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Pessoa sintética' } })
    ).json().id;
    const base = 'patients/' + patient;
    await api('PUT', base + '/links', cookie, [person.id]);
    const profile = (discipline: string) => ({ discipline, registration: 'Coren fictício' });
    const nurse = 'Enfermagem (enfermeiro)';
    await api('PUT', profileUrl, pc2, profile(nurse), 403);
    const assign = (area: string) => api('PUT', profileUrl, cookie, profile(area));
    const post = (template: string, fields: Record<string, string>, expected = 400) =>
      api(
        'POST',
        base + '/encounters',
        pc2,
        {
          requestId: randomUUID(),
          occurredAt: '2025-06-02T10:00:00Z',
          modality: 'Presencial',
          template,
          fields,
        },
        expected,
      );
    const process = { 'Diagnósticos do enfermeiro': 'Informação confidencial de teste' };
    await assign('Enfermagem');
    await post('Processo de enfermagem', process);
    await assign(nurse);
    await post('Processo de enfermagem', process, 200);
    const check = 'Checagem de cuidados sob supervisão';
    const fields = {
      'Referência da prescrição e cuidado previsto': 'Plano de teste',
      'Execução do cuidado': 'Recusado',
      'Motivo, comunicação e providências': 'Comunicação fictícia',
      Intercorrências: 'Não observadas',
      'Pendências e continuidade do cuidado': 'Retorno combinado',
    };
    const supervised = {
      ...fields,
      'Enfermeiro supervisor e referência da orientação': 'Supervisor de teste',
    };
    await post(check, supervised);
    for (const area of ['Enfermagem (técnico)', 'Enfermagem (auxiliar)']) {
      await assign(area);
      const models = (await api('GET', 'care/templates', pc2))
        .json()
        .map((item: { title: string }) => item.title);
      expect(models).toContain(check);
      expect(models).not.toContain('Consulta de enfermagem');
      await post('Processo de enfermagem', process);
      await post(check, fields);
      await post(check, { ...supervised, 'Horário, cuidado executado e resposta': 'Indevido' });
      await post(check, supervised, 200);
    }
    const rows = (await api('GET', base + '/encounters', pc2)).json().items;
    expect(rows).toHaveLength(3);
    expect(rows[2].data.author).toContain(nurse);
    expect(rows[0].data.author).toContain('Enfermagem (auxiliar)');
    expect((await api('GET', 'audit', cookie)).body).not.toContain(
      process['Diagnósticos do enfermeiro'],
    );
    await api('PUT', base + '/links', cookie, []);
    await post(check, supervised, 403);
  }, 20000);

  test('odontograma exige área, vínculo, elemento e faces válidos sem registrar conteúdo na auditoria', async () => {
    const { cookie, pc2, person, profileUrl } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Paciente sintético' } })
    ).json().id;
    const base = 'patients/' + patient;
    const path = base + '/encounters';
    const fields = {
      'Local do registro': 'Dentes',
      Odontograma:
        '16 | Mesial, Oclusal | Descrição sigilosa de teste\n81 | Incisal | Achado sintético',
      'Etapa do plano e confirmação da decisão': 'Etapa de teste',
      'Procedimentos realizados, técnicas e materiais utilizados': 'Registro fictício',
      Intercorrências: 'Não observadas',
      'Resposta, orientações e acompanhamento': 'Retorno agendado',
    };
    const data = {
      requestId: randomUUID(),
      template: 'Evolução odontológica',
      modality: 'Presencial',
      occurredAt: '2025-01-01T10:00:00Z',
      fields,
    };
    await api('PUT', base + '/links', cookie, [person.id]);
    await api('POST', path, pc2, data, 400);
    await api('PUT', profileUrl, cookie, {
      discipline: 'Odontologia',
      registration: 'CRO fictício',
    });
    const models = (await api('GET', 'care/templates', pc2)).json();
    expect(
      models.find((m: { title: string }) => m.title === data.template).rules.Odontograma.widget,
    ).toBe('odontogram');
    for (const Odontograma of [
      '19 | Mesial | Teste',
      '81 | Oclusal | Teste',
      '16 | Mesial | A\n16 | Distal | B',
      '16 | Distal | ',
    ])
      await api('POST', path, pc2, { ...data, fields: { ...fields, Odontograma } }, 400);
    await api(
      'POST',
      path,
      pc2,
      {
        ...data,
        fields: {
          ...fields,
          'Local do registro': 'Região bucal',
          'Região bucal e achados': 'Teste',
        },
      },
      400,
    );
    await api('POST', path, pc2, data);
    await api('POST', path, pc2, data);
    const list = (await api('GET', path, pc2)).json().items;
    expect(list).toHaveLength(1);
    expect(list[0].data.encounter.fields).toEqual(fields);
    expect(list[0].data.body).toContain(fields.Odontograma);
    expect((await api('GET', 'audit', cookie)).body).not.toContain('Descrição sigilosa de teste');
    await api('PUT', base + '/links', cookie, []);
    await api('POST', path, pc2, data, 403);
  }, 20000);

  test('reabilitação limita modelos e relatórios à área atual e protege o histórico', async () => {
    const { cookie, pc2, person, profileUrl, role, psychology } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Pessoa fictícia' } })
    ).json().id;
    const base = 'patients/' + patient;
    await api('PUT', base + '/links', cookie, [person.id]);
    await api('PUT', 'roles/' + role.id, cookie, {
      ...psychology,
      permissions: { ...psychology.permissions, careReports: 'write' },
      version: 1,
    });
    const fields = {
      'Estado inicial e objetivo da sessão': 'Dado reservado de reabilitação',
      'Execução da sessão': 'Impedida',
      'Impedimentos e providências': 'Remarcação combinada',
      Intercorrências: 'Não observadas',
      'Orientações e próximos passos': 'Novo horário',
      'Participação de estagiário': 'Não',
    };
    const visit = {
      template: 'Sessão de Fisioterapia',
      occurredAt: '2025-03-04T11:30:00Z',
      modality: 'Presencial',
      requestId: randomUUID(),
      fields,
    };
    const post = (input: object, status = 400) =>
      api('POST', base + '/encounters', pc2, input, status);
    await post(visit);
    const profile = (discipline: string) =>
      api('PUT', profileUrl, cookie, { discipline, registration: 'CREFITO fictício' });
    await profile('Fisioterapia');
    await post({ ...visit, fields: { ...fields, 'Participação de estagiário': 'Sim' } });
    await post({
      ...visit,
      fields: { ...fields, 'Técnicas, recursos, duração e parâmetros utilizados': 'Oculto' },
    });
    await post(visit, 200);
    const draft = (area: string) => ({
      action: 'draft',
      requestId: randomUUID(),
      draft: {
        title: 'Relatório de ' + area,
        requester: 'Solicitante',
        recipient: 'Paciente',
        place: 'Local',
        purpose: 'Continuidade do cuidado',
        body: 'Evolução funcional de teste.',
      },
    });
    await api('POST', base + '/care-reports', pc2, draft('Fisioterapia'));
    await api('POST', base + '/care-reports', pc2, draft('Terapia ocupacional'), 400);
    await profile('Terapia ocupacional');
    await post({ ...visit, requestId: randomUUID() });
    await post(
      { ...visit, requestId: randomUUID(), template: 'Sessão de Terapia ocupacional' },
      200,
    );
    await api('POST', base + '/care-reports', pc2, draft('Terapia ocupacional'));
    const entries = (await api('GET', base + '/encounters', pc2)).json().items;
    expect(entries).toHaveLength(2);
    expect(entries[1].data.encounter.fields).toEqual(fields);
    expect((await api('GET', 'audit', cookie)).body).not.toContain(
      'Dado reservado de reabilitação',
    );
  }, 20000);

  test('psicoterapia protege síntese, valida transferência e respeita mudança de perfil', async () => {
    const { cookie, pc2, person, profileUrl } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Pessoa fictícia' } })
    ).json().id;
    const path = 'patients/' + patient + '/encounters';
    const links = 'patients/' + patient + '/links';
    const input = {
      requestId: randomUUID(),
      template: 'Encerramento de psicoterapia',
      occurredAt: '2025-08-05T12:00:00Z',
      modality: 'Registro documental',
      fields: {
        Desfecho: 'Transferência',
        'Período, evolução e motivo do encerramento': 'Síntese fictícia reservada',
        'Orientações, apoio e possibilidades de continuidade': 'Contato com o próximo serviço',
      },
    };
    const valid = {
      ...input,
      fields: {
        ...input.fields,
        'Destino, comunicação autorizada e pendências': 'Equipe de referência fictícia',
      },
    };
    await api('PUT', profileUrl, cookie, {
      discipline: 'Psicoterapia',
      registration: 'Identificação fictícia',
    });
    await api('POST', path, pc2, valid, 403);
    await api('PUT', links, cookie, [person.id]);
    await api('POST', path, pc2, input, 400);
    await api(
      'POST',
      path,
      pc2,
      { ...valid, fields: { ...valid.fields, 'Tentativas de contato e resultado': 'Oculto' } },
      400,
    );
    await api('POST', path, pc2, valid);
    const rows = (await api('GET', path, pc2)).json().items;
    expect(rows).toHaveLength(1);
    expect(rows[0].data.encounter.fields).toEqual(valid.fields);
    expect((await api('GET', 'audit', cookie)).body).not.toContain('Síntese fictícia reservada');
    await api('PUT', profileUrl, cookie, { discipline: 'Nutrição', registration: 'CRN fictício' });
    await api('POST', path, pc2, { ...valid, requestId: randomUUID() }, 400);
  }, 20000);

  test('fono valida avaliação remota, etapa inconclusiva e encerramento com vínculo atual', async () => {
    const { cookie, pc2, person, profileUrl } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Paciente Fono' } })
    ).json().id;
    const path = 'patients/' + patient + '/encounters';
    const links = 'patients/' + patient + '/links';
    const post = (template: string, fields: Record<string, string>, expected = 400) =>
      api(
        'POST',
        path,
        pc2,
        {
          template,
          fields,
          modality: 'Remoto',
          requestId: randomUUID(),
          occurredAt: '2025-08-05T12:00:00Z',
        },
        expected,
      );
    await api('PUT', links, cookie, [person.id]);
    const title = 'Avaliação fonoaudiológica';
    const fields = {
      'Demanda, anamnese e informante': 'Demanda sintética privada',
      'Situação da avaliação': 'Inconclusiva',
      'Pendências, exames complementares e plano de reavaliação': 'Retorno após exame',
      'Objetivos e conduta': 'Retomar avaliação',
      'Orientações ao paciente, responsável ou cuidador': 'Orientações registradas',
    };
    await post(title, fields);
    await api('PUT', profileUrl, cookie, {
      discipline: 'Fonoaudiologia',
      registration: 'CRFa fictício',
    });
    const templates = (await api('GET', 'care/templates', pc2)).json();
    const model = templates.find((t: { title: string }) => t.title === title);
    expect(model.rules['Plataforma utilizada'].when).toEqual({
      field: 'modality',
      values: ['Remoto'],
    });
    await post(title, fields);
    const valid = { ...fields, 'Plataforma utilizada': 'Canal sintético' };
    await post(title, { ...valid, 'Situação da avaliação': 'Outra' });
    await post(title, { ...valid, 'Conclusão e referência do laudo': 'Conclusão indevida' });
    await post(title, {
      ...valid,
      'Pendências, exames complementares e plano de reavaliação': ' ',
    });
    await post(title, valid, 200);
    const closure = {
      'Motivo do encerramento': 'Suspensão',
      'Circunstâncias e fundamento do registro': 'Fato sintético',
      'Síntese da evolução e situação final': 'Situação documentada',
    };
    await post('Encerramento fonoaudiológico', closure);
    await post(
      'Encerramento fonoaudiológico',
      { ...closure, 'Continuidade, orientações e encaminhamentos': 'Retorno combinado' },
      200,
    );
    const history = (await api('GET', path, pc2)).json().items;
    expect(history).toHaveLength(2);
    expect(history[1].data.encounter.fields).toEqual(valid);
    expect(history[0].data.body).toContain('Suspensão');
    expect((await api('GET', 'audit', cookie)).body).not.toContain('Demanda sintética privada');
    await api('PUT', links, cookie, []);
    await post(title, valid, 403);
    expect((await api('GET', path, pc2)).json().items).toEqual([]);
  }, 20000);

  test('relatório CMS liberado pelo autor e retirado do portal', async () => {
    const { cookie, pc2, person, role, psychology, profileUrl } = await linkedTeam();
    const p = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Pessoa fictícia' } })
    ).json().id;
    const base = 'patients/' + p;
    await api('PUT', base + '/links', cookie, [person.id]);
    await api('PUT', profileUrl, cookie, {
      discipline: 'Psicologia',
      registration: 'CRP fictício',
    });
    await api('PUT', 'roles/' + role.id, cookie, {
      ...psychology,
      version: 1,
      permissions: { ...psychology.permissions, careReports: 'write' },
    });
    const path = base + '/care-reports';
    const draft = {
      title: 'Laudo psicológico',
      requester: 'Pessoa fictícia',
      recipient: 'Pessoa fictícia',
      purpose: 'Exemplo sintético',
      place: 'Teste',
      body: 'Somente para validar a assinatura.',
      validity: 'Prazo de teste',
    };
    const previousId = randomUUID(),
      id = randomUUID();
    await api('POST', path, pc2, { action: 'draft', requestId: previousId, draft });
    await api('POST', path, pc2, { action: 'review', requestId: id, previousId, confirmed: true });
    const endpoint = path + '/' + id + '/signature';
    const { document } = (await api('POST', endpoint, pc2, { action: 'prepare' })).json();
    const { execFileSync } = await import('node:child_process');
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { X509Certificate } = await import('node:crypto');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const cwd = mkdtempSync(join(tmpdir(), 'hl-test-'));
    try {
      execFileSync(
        'openssl',
        [
          'req',
          '-new',
          '-x509',
          '-nodes',
          '-newkey',
          'ec',
          '-pkeyopt',
          'ec_paramgen_curve:P-256',
          '-addext',
          'basicConstraints=CA:FALSE',
          '-subj',
          '/CN=Teste',
          '-keyout',
          'key',
          '-out',
          'cert',
        ],
        { cwd, stdio: 'ignore' },
      );
      const signature = execFileSync(
        'openssl',
        [
          'cms',
          '-sign',
          '-binary',
          '-signer',
          'cert',
          '-inkey',
          'key',
          '-outform',
          'DER',
          '-md',
          'sha256',
        ],
        { cwd, input: document },
      ).toString('base64');
      const publish = { action: 'publish', signature, confirmRecipient: true };
      await api('POST', endpoint, pc2, publish, 409);
      pins[JSON.parse(document).clinic + '/' + person.id] = new X509Certificate(
        readFileSync(join(cwd, 'cert')),
      ).fingerprint256
        .replaceAll(':', '')
        .toLowerCase();
      await api('POST', endpoint, pc2, publish);
      const account = (await api('POST', base + '/portal', cookie, { action: 'issue' })).json();
      const auth =
        'Bearer ' +
        (await api('POST', 'patient/login', undefined, { ...account, password })).json().session;
      const download = { action: 'download', id };
      expect(
        (await api('POST', 'patient/session', undefined, download, 200, auth)).json(),
      ).toMatchObject({ document, signature });
      await api('POST', endpoint, pc2, { action: 'withdraw' });
      await api('POST', 'patient/session', undefined, download, 404, auth);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
  test('avaliação e entrevista de entrega preservam o limite entre prontuário da equipe e documento do autor', async () => {
    const { cookie, pc2, person, role, psychology, profileUrl } = await linkedTeam();
    const owner = (await api('GET', 'me', cookie)).json().id;
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Pessoa de teste' } })
    ).json().id;
    const base = 'patients/' + patient;
    await api('PUT', base + '/links', cookie, [owner, person.id]);
    await api('PUT', profileUrl, cookie, {
      discipline: 'Psicologia',
      registration: 'CRP fictício',
    });
    await api('PUT', 'roles/' + role.id, cookie, {
      ...psychology,
      version: 1,
      permissions: { ...psychology.permissions, careReports: 'write' },
    });
    const assessment = {
      requestId: randomUUID(),
      template: 'Avaliação psicológica',
      modality: 'Presencial',
      occurredAt: '2025-01-01T16:00:00Z',
      fields: {
        'Demanda e contexto': 'Demanda sintética',
        'Etapa da avaliação': 'Coleta',
        'Fontes e procedimentos utilizados': 'Entrevista',
        'Pendências e plano de continuidade': 'Retorno de teste',
      },
    };
    await api(
      'POST',
      base + '/encounters',
      pc2,
      {
        ...assessment,
        fields: { ...assessment.fields, 'Síntese dos achados pertinentes à equipe': 'Antecipada' },
      },
      400,
    );
    await api('POST', base + '/encounters', pc2, assessment);
    const path = base + '/care-reports';
    const draft = {
      title: 'Laudo psicológico',
      requester: 'Solicitante',
      recipient: 'Destinatário',
      purpose: 'Exemplo fictício',
      place: 'Local de teste',
      body: 'Texto reservado do laudo de teste.',
    };
    const start = { action: 'draft', requestId: randomUUID(), draft };
    await api('POST', path, pc2, start, 400);
    const validity = 'Prazo definido para o exemplo';
    await api(
      'POST',
      path,
      pc2,
      { ...start, draft: { ...draft, validity, title: 'Parecer psicológico' } },
      400,
    );
    await api('POST', path, pc2, { ...start, draft: { ...draft, validity } });
    const review = {
      requestId: randomUUID(),
      action: 'review',
      previousId: start.requestId,
      confirmed: true,
    };
    await api('POST', path, pc2, review);
    const print = path + '/' + review.requestId + '/print';
    expect((await api('POST', print, pc2, {})).json().draft.validity).toBe(validity);
    const receipt = {
      action: 'deliver',
      requestId: randomUUID(),
      previousId: review.requestId,
      confirmed: true,
    };
    const delivery = {
      receivedBy: 'Destinatário',
      authority: 'Vínculo confirmado',
      channel: 'Presencial',
      reference: 'Comprovante de teste',
      feedback: 'Devolutiva reservada',
      deliveredAt: new Date().toISOString(),
    };
    const interview = {
      status: 'held',
      participants: 'Participante confidencial',
      occurredAt: delivery.deliveredAt,
    };
    await api('POST', path, pc2, { ...receipt, delivery }, 400);
    for (const invalid of [
      { ...interview, occurredAt: '2999-01-01T00:00:00Z' },
      { status: 'prevented', reason: ' ' },
      { ...interview, reason: 'Texto indevido' },
    ])
      await api(
        'POST',
        path,
        pc2,
        { ...receipt, delivery: { ...delivery, interview: invalid } },
        400,
      );
    const payload = { ...receipt, delivery: { ...delivery, interview } };
    await api('POST', path, pc2, payload);
    await api('POST', path, pc2, payload);
    await api(
      'POST',
      path,
      pc2,
      {
        ...receipt,
        delivery: { ...delivery, interview: { status: 'prevented', reason: 'Alteração indevida' } },
      },
      409,
    );
    const rows = (await api('GET', path, pc2)).json().items;
    expect(rows).toHaveLength(3);
    expect(rows[0].delivery.interview).toEqual(interview);
    expect(rows[1].delivery).toBeUndefined();
    expect((await api('GET', path, cookie)).json().items).toEqual([]);
    const shared = (await api('GET', base + '/encounters', cookie)).body;
    expect(shared).toContain('Demanda sintética');
    const trail = (await api('GET', 'audit', cookie)).body;
    expect(trail).toContain('clinic.report.deliver');
    for (const text of [draft.body, validity, delivery.feedback, interview.participants]) {
      expect(trail).not.toContain(text);
      expect(shared).not.toContain(text);
    }
  }, 20000);

  test('relatório médico revalida autorização específica ao salvar, revisar e imprimir', async () => {
    const { cookie, pc2, person, role, psychology, profileUrl } = await linkedTeam();
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Teste médico' } })
    ).json().id;
    const base = 'patients/' + patient;
    await api('PUT', base + '/links', cookie, [person.id]);
    await api('PUT', profileUrl, cookie, {
      discipline: 'Psiquiatria',
      registration: 'CRM-SP 00000',
    });
    await api('PUT', 'roles/' + role.id, cookie, {
      ...psychology,
      version: 1,
      permissions: { ...psychology.permissions, careReports: 'write' },
    });
    const path = base + '/care-reports';
    const draft = JSON.parse(
      readFileSync(new URL('./fixtures/medical.json', import.meta.url), 'utf8'),
    );
    const start = { action: 'draft', requestId: randomUUID(), draft };
    await api('POST', path, pc2, start, 409);
    const consent = {
      action: 'grant',
      decidedOn: '2025-03-06',
      expiresOn: null,
      requestId: randomUUID(),
      purpose: 'sharing',
      recipient: draft.recipient,
      scope: draft.purpose,
      representative: null,
      evidence: 'Termo de teste',
    };
    await api('POST', base + '/consents', pc2, consent);
    draft.medical.diagnosis.consentId = consent.requestId;
    await api('POST', path, pc2, start, 409);
    consent.requestId = randomUUID();
    consent.purpose = 'diagnosis';
    draft.medical.diagnosis.consentId = consent.requestId;
    await api('POST', base + '/consents', pc2, consent);
    for (const change of [{ recipient: 'Terceiro' }, { purpose: 'Outra finalidade' }])
      await api('POST', path, pc2, { ...start, draft: { ...draft, ...change } }, 409);
    await api(
      'POST',
      path,
      pc2,
      { ...start, draft: { ...draft, medical: { ...draft.medical, identityChecked: false } } },
      400,
    );
    await api('POST', path, pc2, start);
    const review = {
      requestId: randomUUID(),
      action: 'review',
      previousId: start.requestId,
      confirmed: true,
    };
    await api('POST', path, pc2, review);
    const print = path + '/' + review.requestId + '/print';
    expect((await api('POST', print, pc2, {})).json().draft).toEqual(draft);
    await api('POST', base + '/consents', pc2, {
      action: 'revoke',
      requestId: randomUUID(),
      revokes: consent.requestId,
      evidence: 'Revogação de teste',
      decidedOn: '2025-03-07',
      representative: null,
    });
    await api('POST', print, pc2, {}, 409);
    await api('POST', path, pc2, { ...start, requestId: randomUUID() }, 409);
    await api('POST', path, pc2, {
      ...start,
      requestId: randomUUID(),
      previousId: review.requestId,
      draft: { ...draft, medical: { ...draft.medical, diagnosis: null } },
    });
    expect((await api('GET', 'audit', cookie)).body).not.toContain(draft.medical.diagnosis.text);
    expect((await api('GET', base + '/encounters', pc2)).json().items).toEqual([]);
  }, 20000);

  test('auditoria por paciente cobre apenas páginas retornadas, relatórios e negativas do mesmo tenant', async () => {
    const { cookie, pc2, other, role, person, profile, profileUrl, psychology } =
      await linkedTeam();
    await api('PUT', profileUrl, cookie, profile);
    await api('PUT', 'roles/' + role.id, cookie, {
      ...psychology,
      version: 1,
      permissions: { ...psychology.permissions, careReports: 'write' },
    });
    const create = async (name: string) =>
      (await api('POST', 'entries/patients', cookie, { data: { name } })).json().id;
    const a = await create('Pessoa confidencial');
    const b = await create('Outra pessoa');
    const base = 'patients/' + a;
    for (const patient of [a, b])
      await api('PUT', 'patients/' + patient + '/links', cookie, [person.id]);
    const record = (
      await api('POST', 'entries/records', pc2, {
        data: { patientId: a, body: 'Detalhe de teste confidencial' },
      })
    ).json().id;
    await api('GET', 'entries/records', pc2);
    const draft = {
      action: 'draft',
      requestId: randomUUID(),
      draft: {
        title: 'Relatório de acompanhamento',
        recipient: 'Pessoa de teste',
        requester: 'Paciente',
        purpose: 'Acompanhamento',
        place: 'Cidade',
        body: 'Texto privado do relatório.',
      },
    };
    await api('POST', base + '/care-reports', pc2, draft);
    const ref = randomUUID();
    await api('POST', base + '/care-reports', pc2, {
      action: 'review',
      requestId: ref,
      previousId: draft.requestId,
      confirmed: true,
    });
    await api('POST', base + '/care-reports/' + ref + '/print', pc2, {});
    await api('PUT', base + '/links', cookie, []);
    await api('GET', base + '/care-reports', pc2, undefined, 403);
    await api('GET', base + '/encounters', pc2);
    const path = 'audit?patientId=' + a;
    await api('GET', path, pc2, undefined, 403);
    await api('GET', 'audit?patientId=invalid', cookie, undefined, 400);
    expect((await api('GET', path, other.cookie)).json().items).toEqual([]);
    const trail = await api('GET', path + '&staffId=' + person.id, cookie);
    const events = trail.json().items;
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: 'clinic.entry.created', resourceId: record }),
        expect.objectContaining({ action: 'clinic.entry.listed', resource: 'records' }),
        expect.objectContaining({
          action: 'clinic.report.print_requested',
          resourceId: ref,
          staffName: 'Joana',
        }),
        expect.objectContaining({ action: 'clinic.request.rejected', result: 'denied' }),
      ]),
    );
    expect(
      events.filter((e: { action: string }) => e.action === 'clinic.entry.listed'),
    ).toHaveLength(1);
    for (const value of [
      b,
      draft.draft.body,
      'Detalhe de teste',
      'Pessoa confidencial',
      'patientKeys',
    ])
      expect(trail.body).not.toContain(value);
    expect(
      (await api('GET', 'audit?patientId=' + b + '&staffId=' + person.id, cookie)).json().items,
    ).toEqual([]);
    expect((await api('GET', path + '&resourceId=' + ref, cookie)).json().items).toHaveLength(2);
    expect((await api('GET', path + '&result=denied', cookie)).json().items).toHaveLength(1);
    const first = (await api('GET', path, cookie)).json().items;
    expect(first[0].action).toBe('clinic.audit.viewed');
    const cursor = first[1].id;
    const page = (await api('GET', path + '&before=' + cursor, cookie)).json().items;
    expect(page).toEqual(first.slice(2));
    const { rows } = await db.query(
      'SELECT metadata FROM audit_events WHERE resource_id=$1 AND action=$2',
      [ref, 'clinic.report.print_requested'],
    );
    expect(rows[0].metadata.patientKeys).toHaveLength(1);
    expect(JSON.stringify(rows[0].metadata)).not.toContain(a);
  }, 20000);

  test('relatórios exigem permissão, revisão vigente e entrega rastreável', async () => {
    const { cookie, other, psychology, role, person, pc2, profile, profileUrl } =
      await linkedTeam();
    await api('PUT', profileUrl, cookie, profile);
    const patient = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Paciente sintético' } })
    ).json();
    const ownerId = (await api('GET', 'me', cookie)).json().id;
    const links = 'patients/' + patient.id + '/links';
    await api('PUT', links, cookie, [ownerId, person.id]);
    await api('POST', 'entries/records', pc2, {
      data: { patientId: patient.id, body: 'Revisão sintética em equipe' },
    });
    const reportPath = 'patients/' + patient.id + '/care-reports';
    await api('GET', reportPath, pc2, undefined, 403);
    const grantReports = async (version: number, access: string) =>
      api('PUT', 'roles/' + role.id, cookie, {
        ...psychology,
        permissions: { ...psychology.permissions, careReports: access },
        version,
      });
    await grantReports(1, 'read');
    expect((await api('GET', reportPath, pc2)).json().items).toEqual([]);
    const reportDraft = {
      action: 'draft',
      requestId: randomUUID(),
      draft: {
        title: 'Relatório de acompanhamento',
        requester: 'Pessoa sintética',
        recipient: 'Destinatário autorizado',
        purpose: 'Continuidade do cuidado',
        place: 'São Paulo',
        body: 'Conteúdo clínico do relatório de teste.',
      },
    };
    await api('POST', reportPath, pc2, reportDraft, 403);
    await grantReports(2, 'write');
    await api('POST', reportPath, other.cookie, reportDraft, 403);
    await api('POST', reportPath, pc2, { ...reportDraft, author: 'forjado' }, 400);
    await api(
      'POST',
      reportPath,
      pc2,
      { ...reportDraft, draft: { ...reportDraft.draft, title: 'Laudo psicológico' } },
      400,
    );
    await api('POST', reportPath, pc2, reportDraft);
    await api('POST', reportPath, pc2, reportDraft);
    await api(
      'POST',
      reportPath,
      pc2,
      { ...reportDraft, draft: { ...reportDraft.draft, recipient: 'Outro destinatário' } },
      409,
    );
    const prior = reportDraft.requestId;
    await api('POST', reportPath + '/' + prior + '/print', pc2, {}, 409);
    const updated = { ...reportDraft, requestId: randomUUID(), previousId: prior };
    await api('POST', reportPath, pc2, updated);
    const review = {
      action: 'review',
      previousId: updated.requestId,
      requestId: randomUUID(),
      confirmed: true,
    };
    await api('POST', reportPath, pc2, { ...review, previousId: prior }, 409);
    await api('POST', reportPath, pc2, { ...review, confirmed: false }, 400);
    await api('PUT', profileUrl, cookie, { ...profile, registration: 'CRN atualizado' });
    await api('POST', reportPath, pc2, review, 409);
    await api('PUT', profileUrl, cookie, profile);
    await api('POST', reportPath, pc2, review);
    await api('PUT', profileUrl, cookie, { ...profile, registration: 'CRN atualizado' });
    await api('POST', reportPath + '/' + review.requestId + '/print', pc2, {}, 409);
    await api('PUT', profileUrl, cookie, profile);
    const print = (
      await api('POST', reportPath + '/' + review.requestId + '/print', pc2, {})
    ).json();
    expect(print).toMatchObject({
      patient: 'Paciente sintético',
      version: 2,
      author: 'Joana · Nutrição · CRN fictício · Ambulatório',
      draft: reportDraft.draft,
    });
    expect(JSON.stringify(print)).not.toContain('Revisão sintética em equipe');
    const receipt = {
      action: 'deliver',
      requestId: randomUUID(),
      previousId: review.requestId,
      confirmed: true,
      delivery: {
        receivedBy: 'Destinatário autorizado',
        authority: 'Identificação conferida',
        deliveredAt: new Date().toISOString(),
        channel: 'Presencial',
        reference: 'Termo fictício 1',
        feedback: 'Devolutiva realizada',
      },
    };
    await api(
      'POST',
      reportPath,
      pc2,
      { ...receipt, delivery: { ...receipt.delivery, deliveredAt: '2020-01-01T12:00:00Z' } },
      400,
    );
    await api('POST', reportPath, pc2, receipt);
    await api('POST', reportPath, pc2, { ...receipt, requestId: randomUUID() }, 409);
    await api(
      'POST',
      reportPath,
      pc2,
      { ...updated, requestId: randomUUID(), previousId: receipt.requestId },
      409,
    );
    const versions = (await api('GET', reportPath, pc2)).json().items;
    expect(versions).toHaveLength(4);
    expect(versions[0]).toMatchObject({
      action: 'deliver',
      superseded: false,
      delivery: receipt.delivery,
    });
    expect(versions[1].superseded).toBe(true);
    const storedReport = await db.query<{ ciphertext: Buffer }>(
      'SELECT ciphertext FROM clinic_care_reports WHERE id=$1',
      [prior],
    );
    expect(storedReport.rows[0]!.ciphertext.includes(Buffer.from(reportDraft.draft.body))).toBe(
      false,
    );
    await expect(
      db.query('UPDATE clinic_care_reports SET ciphertext=ciphertext WHERE id=$1', [prior]),
    ).rejects.toMatchObject({ code: '23514' });
    expect((await api('GET', 'audit', cookie)).body).not.toContain(receipt.delivery.reference);

    const nutrition = JSON.parse(
      readFileSync(new URL('./fixtures/nutrition.json', import.meta.url), 'utf8'),
    );
    const plan = {
      ...reportDraft,
      requestId: randomUUID(),
      draft: { ...reportDraft.draft, title: 'Plano alimentar', nutrition },
    };
    await api('POST', reportPath, pc2, plan, 400);
    const nutritionProfile = { ...profile, registration: 'CRN-3 00000' };
    await api('PUT', profileUrl, cookie, { ...nutritionProfile, discipline: 'Psicologia' });
    await api('POST', reportPath, pc2, plan, 400);
    await api('PUT', profileUrl, cookie, nutritionProfile);
    for (const invalid of [
      { meals: [] },
      { time: '24:00' },
      { date: '2025-02-30' },
      { macros: '' },
      { meals: Array(17).fill(nutrition.meals[0]) },
    ]) {
      await api(
        'POST',
        reportPath,
        pc2,
        { ...plan, draft: { ...plan.draft, nutrition: { ...nutrition, ...invalid } } },
        400,
      );
    }
    await api(
      'POST',
      reportPath,
      pc2,
      { ...plan, draft: { ...reportDraft.draft, nutrition } },
      400,
    );
    await api(
      'POST',
      reportPath,
      pc2,
      { ...plan, draft: { ...reportDraft.draft, title: 'Plano alimentar' } },
      400,
    );
    await api('POST', reportPath, pc2, plan);
    await api('POST', reportPath, pc2, plan);
    const revised = { ...review, requestId: randomUUID(), previousId: plan.requestId };
    await api('POST', reportPath, pc2, revised);
    const mealPrint = reportPath + '/' + revised.requestId + '/print';
    expect((await api('POST', mealPrint, pc2, {})).json().draft.nutrition).toEqual(nutrition);
    expect((await api('GET', 'audit', cookie)).body).not.toContain('Porção reservada');
    expect((await api('GET', reportPath, cookie)).json().items).toEqual([]);
    await api('POST', reportPath + '/' + review.requestId + '/print', cookie, {}, 404);
    await api('PUT', links, cookie, [ownerId]);
    await api('GET', reportPath, pc2, undefined, 403);
    await api('PUT', links, cookie, [ownerId, person.id]);
    await grantReports(3, 'none');
    await api('GET', reportPath, pc2, undefined, 403);
  }, 20000);

  test('PCs compartilham agenda, mas acesso e concorrência são decididos no servidor', async () => {
    const page = await app.inject({ url: '/clinic/' });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Healthly Clínica');
    expect((await app.inject({ method: 'POST', url: '/clinic/api/logout' })).statusCode).toBe(403);

    const {
      clinicId,
      cookie,
      other,
      defaults,
      psychology,
      role,
      person,
      pc2,
      profile,
      profileUrl,
    } = await linkedTeam();
    await api('PUT', profileUrl, pc2, profile, 403);
    await api('PUT', profileUrl, other.cookie, profile, 404);
    await api('PUT', profileUrl, cookie, profile);
    const catalog = (await api('GET', 'care/templates', pc2)).json();
    expect(catalog).toContainEqual(expect.objectContaining({ title: 'Avaliação nutricional' }));
    expect(catalog).not.toContainEqual(expect.objectContaining({ title: 'Consulta médica' }));
    const switched = await app.inject({
      url: '/clinic/api/me',
      headers: { cookie: pc2, 'x-healthly-actor': other.owner },
    });
    expect(switched.statusCode).toBe(401);
    await api('POST', 'team/' + person.id + '/revoke', pc2, {}, 403);
    await api('POST', 'team/' + person.id + '/revoke', other.cookie, {}, 404);
    const supplied = { requestId: randomUUID(), data: { name: 'Paciente sintético' } };
    const patient = (await api('POST', 'entries/patients', cookie, supplied)).json<{
      id: string;
    }>();
    expect((await api('POST', 'entries/patients', cookie, supplied)).json()).toEqual(patient);
    await api(
      'POST',
      'entries/patients',
      cookie,
      { ...supplied, data: { name: 'Outro nome' } },
      409,
    );
    const unlinked = (
      await api('POST', 'entries/patients', cookie, { data: { name: 'Outro paciente' } })
    ).json<{ id: string }>();
    await api('PUT', 'patients/' + patient.id + '/links', cookie, [person.id]);
    const list = (await api('GET', 'entries/patients', pc2)).json();
    expect(list.items.map((item: { id: string }) => item.id)).toEqual([patient.id]);
    expect((await api('GET', 'entries/patients', other.cookie)).json().items).toEqual([]);
    await api('POST', 'entries/patients', pc2, { data: { name: 'Sem permissão' } }, 403);
    await api(
      'POST',
      'entries/records',
      pc2,
      { data: { patientId: unlinked.id, body: 'Bloqueado' } },
      403,
    );
    await api('GET', 'entries/billing', pc2, undefined, 403);

    const appointment = {
      patientId: patient.id,
      professionalId: person.id,
      startsAt: '2031-02-02T10:00:00Z',
      endsAt: '2031-02-02T11:00:00Z',
      status: 'scheduled',
      kind: 'individual',
    };
    const anotherOwnerPc = await login(clinicId, 'titular');
    const overlap = await Promise.all(
      [cookie, anotherOwnerPc].map((session) =>
        app.inject({
          method: 'POST',
          url: '/clinic/api/entries/schedule',
          headers: { cookie: session, 'x-healthly-clinic': '1' },
          payload: { data: appointment },
        }),
      ),
    );
    expect(overlap.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    const persisted = (await api('GET', 'entries/schedule', pc2)).json().items[0];
    expect(persisted.data).toEqual(appointment);
    await api('PUT', 'entries/schedule/' + persisted.id, cookie, {
      data: { ...appointment, status: 'confirmed' },
      version: 1,
    });
    await api(
      'PUT',
      'entries/schedule/' + persisted.id,
      anotherOwnerPc,
      { data: { ...appointment, status: 'cancelled' }, version: 1 },
      409,
    );

    const encounter = {
      template: 'Plano alimentar',
      fields: { 'Metas pactuadas e revisão': 'Revisão sintética em equipe' },
      modality: 'Presencial',
      occurredAt: '2031-02-02T10:00:00Z',
      requestId: randomUUID(),
    };
    const path = 'patients/' + patient.id + '/encounters';
    await api('POST', 'patients/' + unlinked.id + '/encounters', pc2, encounter, 403);
    await api('POST', path, pc2, { ...encounter, template: 'Consulta médica' }, 400);
    await api('POST', path, pc2, { ...encounter, fields: { invalido: 'valor sintético' } }, 400);
    const encounterId = (await api('POST', path, pc2, encounter)).json();
    expect((await api('POST', path, pc2, encounter)).json()).toEqual(encounterId);
    const history = (await api('GET', path, pc2)).json().items;
    expect(history).toHaveLength(1);
    expect(history[0].data.encounter.fields).toEqual(encounter.fields);
    const linked = (await api('GET', 'care/patients', pc2)).json().items;
    expect(linked).toEqual([{ id: patient.id, name: 'Paciente sintético' }]);
    expect(history[0].data.author).toBe('Joana · Nutrição · CRN fictício · Ambulatório');
    expect(history[0].data.body).toContain('Revisão sintética em equipe');
    expect((await api('GET', path, other.cookie)).json().items).toEqual([]);
    await api('GET', 'audit', pc2, undefined, 403);
    const trail = await api('GET', 'audit?result=denied&staffId=' + person.id, cookie);
    expect(trail.json().items.length).toBeGreaterThan(2);
    expect(trail.body).not.toContain('Revisão sintética');
    expect((await api('GET', 'audit', other.cookie)).body).not.toContain(person.id);
    await api('GET', 'audit?before=9999999999999999999', cookie, undefined, 400);
    const personal = 'patients/' + patient.id + '/restricted-notes';
    const secret = { requestId: randomUUID(), body: 'Observação exclusiva da autora' };
    await api('POST', personal, pc2, { ...secret, author: other.owner }, 400);
    await api('POST', personal, pc2, secret);
    await api('POST', personal, pc2, secret);
    await api('POST', personal, pc2, { ...secret, body: 'Outra anotação' }, 409);
    await api('POST', personal, pc2, {
      requestId: randomUUID(),
      body: 'Complemento sintético',
      amendmentOf: secret.requestId,
    });
    const sharedPath = path + '/' + encounterId.id;
    const notePath = personal + '/' + secret.requestId;
    expect((await api('GET', sharedPath, pc2)).json()).toEqual(history[0]);
    await api('GET', path + '/invalid', pc2, undefined, 400);
    await api('GET', path + '/' + secret.requestId, pc2, undefined, 404);
    await api('GET', personal + '/' + encounterId.id, pc2, undefined, 404);
    await api('GET', sharedPath, other.cookie, undefined, 403);
    await api('GET', notePath, other.cookie, undefined, 403);
    await api('PUT', 'patients/' + unlinked.id + '/links', cookie, [person.id]);
    await api(
      'GET',
      'patients/' + unlinked.id + '/encounters/' + encounterId.id,
      pc2,
      undefined,
      404,
    );
    await api(
      'GET',
      'patients/' + unlinked.id + '/restricted-notes/' + secret.requestId,
      pc2,
      undefined,
      404,
    );
    await api('PUT', 'patients/' + unlinked.id + '/links', cookie, []);
    const privateHistory = (await api('GET', personal, pc2)).json();
    expect((await api('GET', notePath, pc2)).json()).toEqual(privateHistory.items[1]);
    expect(privateHistory.items).toHaveLength(2);
    expect(privateHistory.items[1].data.body).toBe(secret.body);
    expect(
      (await api('GET', personal + '?before=' + privateHistory.items[0].id, pc2)).json().items,
    ).toHaveLength(1);
    expect((await api('GET', path, pc2)).body).not.toContain(secret.body);
    await api('GET', personal, other.cookie, undefined, 403);
    const ownerId = (await api('GET', 'me', cookie)).json().id;
    await api('PUT', 'patients/' + patient.id + '/links', cookie, [ownerId, person.id]);
    expect((await api('GET', personal, cookie)).json().items).toEqual([]);
    await api('GET', notePath, cookie, undefined, 404);
    expect((await api('GET', sharedPath, cookie)).json()).toEqual(history[0]);
    expect((await api('GET', 'entries/records', cookie)).body).not.toContain(secret.body);
    await api(
      'POST',
      personal,
      cookie,
      { requestId: randomUUID(), body: 'Tentativa de adendo', amendmentOf: secret.requestId },
      404,
    );
    await api(
      'POST',
      'entries/records',
      pc2,
      { data: { patientId: patient.id, body: 'Adendo público', amendmentOf: secret.requestId } },
      404,
    );
    await api('PUT', 'patients/' + patient.id + '/links', cookie, [ownerId]);
    await api('GET', personal, pc2, undefined, 403);
    await api('GET', sharedPath, pc2, undefined, 403);
    await api('GET', notePath, pc2, undefined, 403);
    await api('POST', personal, pc2, secret, 403);
    await api('PUT', 'patients/' + patient.id + '/links', cookie, [person.id]);
    const raw = await db.query<{ ciphertext: Buffer }>(
      'SELECT ciphertext FROM clinic_restricted_notes WHERE id=$1',
      [secret.requestId],
    );
    expect(raw.rows[0]!.ciphertext.includes(Buffer.from(secret.body))).toBe(false);
    await expect(
      db.query('DELETE FROM clinic_restricted_notes WHERE id=$1', [secret.requestId]),
    ).rejects.toMatchObject({ code: '23514' });
    const logs = await api('GET', 'audit', cookie);
    expect(logs.body).toContain('clinic.restricted.created');
    expect(logs.body).toContain('clinic.restricted.viewed');
    expect(logs.body).toContain('clinic.encounter.viewed');
    expect(logs.body).not.toContain('Revisão sintética');
    expect(logs.body).not.toContain(secret.body);
    const note = { patientId: patient.id, body: 'Registro sintético protegido.' };
    const saved = (await api('POST', 'entries/records', pc2, { data: note })).json();
    await api('PUT', 'entries/records/' + saved.id, pc2, { data: note, version: 1 }, 403);
    await expect(
      db.query('UPDATE clinic_entries SET version=version+1 WHERE clinic_id=$1 AND id=$2', [
        clinicId,
        saved.id,
      ]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      db.query('DELETE FROM clinic_entries WHERE clinic_id=$1 AND id=$2', [clinicId, saved.id]),
    ).rejects.toMatchObject({ code: '23514' });
    const stored = await db.query<{ ciphertext: Buffer }>(
      'SELECT ciphertext FROM clinic_entries WHERE clinic_id=$1 AND id=$2',
      [clinicId, saved.id],
    );
    expect(stored.rows[0]?.ciphertext.includes(Buffer.from(note.body))).toBe(false);
    await api('PUT', 'roles/' + role.id, cookie, {
      ...psychology,
      permissions: defaults,
      version: 1,
    });
    await api('GET', 'entries/records', pc2, undefined, 403);
    await api('GET', personal, pc2, undefined, 403);
    await api('GET', sharedPath, pc2, undefined, 403);
    await api('GET', notePath, pc2, undefined, 403);
    await api('PUT', 'team/' + person.id, cookie, { roleId: role.id, active: false });
    await api('GET', 'me', pc2, undefined, 401);
    const staff = (await api('GET', 'me', cookie)).json();
    const ended = await api('POST', 'team/' + staff.id + '/revoke', cookie, {});
    expect(ended.json().revoked).toBeGreaterThan(0);
    await api('GET', 'me', anotherOwnerPc, undefined, 401);
  }, 15_000);

  test('migração v3 preserva decisões sem conceder acesso histórico e reverte cópias inválidas', async () => {
    const { cookie, clinicId, pc2, other } = await linkedTeam();
    const code = (await api('POST', 'import/code', cookie)).json().code;
    const send = (payload: object, status = 200) =>
      api('POST', 'import', undefined, payload, status, 'Bearer ' + code);
    const fixture = (name: string) =>
      JSON.parse(readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url), 'utf8'));
    const base = fixture('transfer-v2');
    const consents = fixture('consents-v3');
    const referral = fixture('referral-v3');
    const exams = fixture('exam-v3');
    const goals = fixture('goal-v3');
    const copy = {
      ...base,
      version: 3,
      consents,
      followUps: [...base.followUps, ...referral, ...exams, ...goals],
    };
    const unordered = structuredClone(copy);
    unordered.followUps.at(-7).input.reviewedOn = '2024-12-28';
    await send(unordered, 400);
    const wrong = structuredClone(copy);
    wrong.followUps.at(-13).author = 'titular';
    await send(wrong, 400);
    const [grant, decline, revoke] = consents;
    const path = 'patients/' + grant.patientId + '/consents';
    const second = { ...base.entries[0], id: randomUUID() };
    await send({ ...base, version: 3 }, 400);
    await send(
      {
        ...copy,
        entries: [...copy.entries, second],
        consents: [grant, { ...revoke, patientId: second.id }],
      },
      400,
    );
    await send({ ...copy, consents: [grant, { ...revoke, author: 'ausente' }] }, 400);
    await send(
      {
        ...copy,
        consents: [
          grant,
          decline,
          { ...revoke, input: { ...revoke.input, revokes: decline.input.requestId } },
        ],
      },
      400,
    );
    await send(
      {
        ...copy,
        consents: [grant, { ...revoke, input: { ...revoke.input, decidedOn: '2024-12-31' } }],
      },
      400,
    );
    await send(
      {
        ...copy,
        consents: [...consents, { ...revoke, input: { ...revoke.input, requestId: randomUUID() } }],
      },
      400,
    );
    expect(
      (await db.query('SELECT 1 FROM clinic_consents WHERE clinic_id=$1', [clinicId])).rowCount,
    ).toBe(0);
    const result = (await send(copy)).json();
    expect(result.followUps).toBe(18);
    const goalList = (
      await api(
        'GET',
        'care/follow-ups?patientId=' + grant.patientId + '&taskId=' + goals[0].taskId,
        pc2,
      )
    ).json().items;
    expect(goalList.find((item: { action: string }) => item.action === 'done')).toMatchObject({
      goal: goals[0].input.goal,
      reviewCount: 2,
      assessment: goals[3].input.assessment,
    });
    expect(goalList.find((item: { action: string }) => item.action === 'update')).toMatchObject({
      reviewer: 'Joana',
      assessment: goals[1].input.assessment,
      nextSteps: goals[1].input.progress,
    });
    const examList = (
      await api(
        'GET',
        'care/follow-ups?patientId=' + grant.patientId + '&taskId=' + exams[0].taskId,
        pc2,
      )
    ).json().items;
    expect(examList.find((item: { action: string }) => item.action === 'done')).toMatchObject({
      exam: {
        result: exams[3].input.result,
        review: { reviewer: 'Joana' },
        attempt: exams[5].input.attempt,
        attemptCount: 1,
        communication: exams[6].input.communication,
      },
    });
    const referrals = (
      await api(
        'GET',
        'care/follow-ups?patientId=' + grant.patientId + '&taskId=' + referral[0].taskId,
        pc2,
      )
    ).json().items;
    expect(referrals.find((row: { action: string }) => row.action === 'done')).toMatchObject({
      accepted: true,
      destination: referral[0].input.destination,
      reply: referral[2].input.reply,
    });
    expect(result.consents).toEqual({ grant: 1, decline: 1, revoke: 1 });
    expect((await send(copy)).json()).toEqual(result);
    await send({ ...copy, consents: [] }, 409);
    await api('GET', path, cookie, undefined, 403);
    await api('GET', path, other.cookie, undefined, 403);
    const list = (await api('GET', path, pc2)).json().items;
    expect(list).toHaveLength(3);
    expect(list[0]).toMatchObject({
      action: 'revoke',
      author: 'Titular',
      own: false,
      revokes: grant.input.requestId,
      createdAt: '2025-01-02T10:00:02.000Z',
    });
    expect(list[1]).toMatchObject({ action: 'decline', author: 'Joana', own: true });
    expect(list[2]).toMatchObject({
      action: 'grant',
      author: 'Joana',
      representative: grant.input.representative,
      expiresOn: grant.input.expiresOn,
    });
    await api('POST', path, pc2, grant.input);
    await api('POST', path, pc2, { ...revoke.input, requestId: randomUUID() }, 409);
    const trail = (await api('GET', 'audit', cookie)).body;
    expect(trail).toContain('clinic.import.completed');
    expect(trail).not.toContain(code);
    expect(trail).not.toContain(digest(code));
    const ref = JSON.parse(trail).items.find(
      (item: { action: string }) => item.action === 'clinic.import.completed',
    ).resourceId;
    expect(ref).toMatch(/^import-[a-f0-9]{32}$/);
    expect(list.every((item: { importReference: string }) => item.importReference === ref)).toBe(
      true,
    );
    const events = (await api('GET', 'audit?resourceId=' + ref, cookie)).json().items;
    expect(events.map((e: { action: string }) => e.action)).toEqual(
      expect.arrayContaining([
        'clinic.import.authorized',
        'clinic.import.rejected',
        'clinic.import.completed',
        'clinic.import.replayed',
      ]),
    );
    expect(events.every((e: { resourceId: string }) => e.resourceId === ref)).toBe(true);
    expect((await api('GET', 'audit?resourceId=' + ref, other.cookie)).json().items).toEqual([]);
    await api('GET', 'audit?resourceId=' + ref, pc2, undefined, 403);
    await api('GET', 'audit?resourceId=invalid', cookie, undefined, 400);
    expect(trail).not.toContain(grant.input.evidence);
    expect(trail).not.toContain(grant.input.representative.name);
  }, 20000);

  test('migração v2 importa a cópia do SQLCipher e reverte históricos incoerentes', async () => {
    const { cookie, clinicId, pc2, person, other } = await linkedTeam();
    const code = (await api('POST', 'import/code', cookie)).json().code;
    const send = (payload: object, status = 200) =>
      api('POST', 'import', undefined, payload, status, 'Bearer ' + code);
    const copy = JSON.parse(
      readFileSync(new URL('./fixtures/transfer-v2.json', import.meta.url), 'utf8'),
    );
    const patient = copy.entries[0].id;
    const path = 'patients/' + patient;
    const wrongRevision = structuredClone(copy);
    wrongRevision.summaries[1].input.previousId = null;
    await send(wrongRevision, 400);
    const wrongAuthor = structuredClone(copy);
    wrongAuthor.observations[1].author = 'titular';
    await send(wrongAuthor, 400);
    const wrongAssignee = structuredClone(copy);
    wrongAssignee.followUps[2].author = 'titular';
    await send(wrongAssignee, 400);
    const missing = structuredClone(copy);
    missing.followUps.at(-1).input.assigneeId = 'ausente';
    await send(missing, 400);
    expect(
      (
        await db.query('SELECT count(*)::int AS total FROM clinic_entries WHERE clinic_id=$1', [
          clinicId,
        ])
      ).rows[0].total,
    ).toBe(0);
    const result = (await send(copy)).json();
    expect(result).toMatchObject({
      patients: 1,
      summaries: 3,
      observations: 2,
      followUps: 4,
      openTasks: 1,
      links: 1,
    });
    expect((await send(copy)).json()).toEqual(result);
    await send({ ...copy, links: [] }, 409);
    const summary = path + '/care-summary?kind=allergies';
    await api('GET', summary, cookie, undefined, 403);
    await api('GET', summary, other.cookie, undefined, 403);
    expect(result).not.toHaveProperty('consents');
    const latest = (await api('GET', summary, pc2)).json().entry;
    expect(latest).toMatchObject({
      version: 2,
      author: 'Joana',
      status: 'reported',
      previousId: copy.summaries[0].input.requestId,
    });
    expect((await api('GET', summary + '&id=' + latest.previousId, pc2)).json().entry.status).toBe(
      'unknown',
    );
    const measures = (await api('GET', path + '/observations', pc2)).json().items;
    expect(measures[0]).toMatchObject({ action: 'void', voids: measures[1].id, own: true });
    expect(measures[1]).toMatchObject({ value: '1.000123', createdAt: '2025-01-02T10:00:00.000Z' });
    const queue = 'care/follow-ups?patientId=' + patient;
    const open = (await api('GET', queue, pc2)).json().items;
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ available: true, assigneeId: person.id, version: 1 });
    const closed = (await api('GET', queue + '&state=closed', pc2)).json().items[0];
    expect(closed).toMatchObject({
      action: 'done',
      version: 3,
      description: 'Revisar plano',
      dueDate: '2025-02-02',
    });
    await api('POST', path + '/follow-ups', pc2, {
      action: 'done',
      requestId: randomUUID(),
      previousId: open[0].id,
      progress: 'Retorno registrado',
    });
    await api('POST', path + '/care-summary', pc2, {
      ...copy.summaries[1].input,
      requestId: randomUUID(),
      previousId: latest.id,
    });
    const trail = (await api('GET', 'audit', cookie)).body;
    expect(trail).toContain('clinic.import.rejected');
    expect(trail).toContain('clinic.import.replayed');
    expect(trail).not.toContain('Revisar plano');
  }, 20000);

  test('migração exige base vazia, preserva dados e aceita repetição da mesma cópia', async () => {
    const { cookie, clinicId } = await newClinic();
    const code = (await api('POST', 'import/code', cookie)).json<{ code: string }>().code;
    const patientId = randomUUID();
    const docId = randomUUID();
    const chargeId = randomUUID();
    const createdAt = '2030-01-01T00:00:00+00:00';
    const payload = {
      version: 1,
      links: [],
      entries: [
        {
          id: patientId,
          module: 'patients',
          version: 3,
          createdAt,
          data: { name: 'Pessoa sintética' },
        },
        {
          id: docId,
          module: 'documents',
          version: 1,
          createdAt,
          data: {
            patientId,
            title: 'Documento sintético',
            type: 'report',
            content: 'Texto sintético',
          },
        },
        {
          id: chargeId,
          module: 'billing',
          version: 1,
          createdAt,
          data: { patientId, description: 'Cobrança teste', amount: 12500, dueDate: '2030-01-01' },
        },
        {
          id: randomUUID(),
          module: 'payments',
          version: 1,
          createdAt,
          data: { chargeId, amount: 12500, method: 'pix', paidAt: createdAt },
        },
      ],
    };
    const first = await api('POST', 'import', undefined, payload, 200, 'Bearer ' + code);
    expect(first.json()).toMatchObject({ patients: 1, documents: 1, billing: 1, payments: 1 });
    expect((await api('POST', 'import', undefined, payload, 200, 'Bearer ' + code)).json()).toEqual(
      first.json(),
    );
    await api('POST', 'import/code', cookie, undefined, 409);
    const count = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM clinic_entries WHERE clinic_id=$1',
      [clinicId],
    );
    expect(count.rows[0]?.count).toBe(4);
    expect((await api('GET', 'entries/billing', cookie)).json().items[0].paid).toBe(12500);
  }, 15_000);
});
