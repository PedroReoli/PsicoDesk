import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { PostgresDatabase } from '../repositories/postgres/database.js';
import { buildDeterministicTestApp } from '../testing/test-app.js';
import { digest, token } from './crypto.js';
import { ClinicImport } from './import.js';
import { ClinicService } from './service.js';

const url = process.env.CLINIC_TEST_DATABASE_URL;
const key = '91'.repeat(32);
const password = 'somente-uma-senha-de-teste';

describe.skipIf(!url)('Clínica Multi-PC com PostgreSQL', () => {
  let db: PostgresDatabase;
  let app: FastifyInstance;

  beforeAll(async () => {
    db = new PostgresDatabase(url!);
    ({ app } = await buildDeterministicTestApp({
      production: true,
      clinic: { service: new ClinicService(db, key), importer: new ClinicImport(db, key) },
    }));
  });
  afterAll(async () => {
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
        'x-psicodesk-clinic': '1',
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

  test('PCs compartilham agenda, mas acesso e concorrência são decididos no servidor', async () => {
    const page = await app.inject({ url: '/clinic/' });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('PsicoDesk Clínica');
    expect((await app.inject({ method: 'POST', url: '/clinic/api/logout' })).statusCode).toBe(403);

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
          headers: { cookie: session, 'x-psicodesk-clinic': '1' },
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

    const note = { patientId: patient.id, body: 'Registro sintético protegido.' };
    const saved = (await api('POST', 'entries/records', pc2, { data: note })).json();
    await api('PUT', 'entries/records/' + saved.id, pc2, { data: note, version: 1 }, 403);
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
    await api('PUT', 'team/' + person.id, cookie, { roleId: role.id, active: false });
    await api('GET', 'me', pc2, undefined, 401);
  }, 15_000);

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
