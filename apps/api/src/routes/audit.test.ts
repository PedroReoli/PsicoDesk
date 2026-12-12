import { afterEach, describe, expect, it } from 'vitest';
import { buildDeterministicTestApp, deterministicFixture as fixture } from '../testing/test-app.js';
import { MemoryAuditRepository } from '../testing/fakes.js';

describe('Auditoria HTTP', () => {
  let built: Awaited<ReturnType<typeof buildDeterministicTestApp>> | undefined;

  afterEach(async () => {
    await built?.app.close();
    built = undefined;
  });

  async function token(
    clinicId: string = fixture.clinicId,
    deviceId: string = fixture.senderDeviceId,
  ) {
    const response = await built!.app.inject({
      method: 'POST',
      url: '/v1/auth/token',
      payload: { clinicId, deviceId, deviceSecret: fixture.deviceSecret },
    });
    expect(response.statusCode).toBe(200);
    return response.json<{ accessToken: string }>().accessToken;
  }

  function read(path: string, accessToken?: string, headers: Record<string, string> = {}) {
    return built!.app.inject({
      url: `/v1/audit/${path}`,
      headers: { ...headers, ...(accessToken && { authorization: `Bearer ${accessToken}` }) },
    });
  }

  it('exige autenticação e escopo próprio em ambas as rotas', async () => {
    built = await buildDeterministicTestApp();
    const receiverToken = await token(fixture.clinicId, fixture.receiverDeviceId);
    for (const path of ['events', 'summary']) {
      expect((await read(path)).statusCode).toBe(401);
      const denied = await read(path, receiverToken);
      expect(denied.statusCode).toBe(403);
      expect(denied.headers['cache-control']).toBe('no-store');
    }
  });

  it('pagina em ordem estável e isola eventos de outra clínica', async () => {
    built = await buildDeterministicTestApp();
    const ownToken = await token();
    const otherToken = await token(fixture.otherClinicId, fixture.otherDeviceId);
    await read('summary', ownToken);
    await read('summary', otherToken);
    const first = (await read('events?limit=1', ownToken)).json();
    expect(first.items).toEqual([
      expect.objectContaining({ action: 'audit.summary_read', deviceId: fixture.senderDeviceId }),
    ]);
    expect(first.nextCursor).toBe(first.items[0].id);
    const second = (await read(`events?limit=1&before=${first.nextCursor}`, ownToken)).json();
    expect(second.items).toEqual([
      expect.objectContaining({ action: 'device.token_issue', deviceId: fixture.senderDeviceId }),
    ]);
    expect(second.nextCursor).toBeNull();
    const otherItems = (await read('events', otherToken)).json().items;
    expect(otherItems).not.toHaveLength(0);
    for (const event of otherItems) expect(event.deviceId).toBe(fixture.otherDeviceId);
  });

  it('registra negação autenticada e não atribui evento a uma identidade desconhecida', async () => {
    built = await buildDeterministicTestApp();
    const ownerToken = await token();
    const receiverToken = await token(fixture.clinicId, fixture.receiverDeviceId);
    await read('summary');
    await read('summary', receiverToken);
    const denied = await read('events?result=denied', ownerToken);
    expect(denied.json().items).toEqual([
      expect.objectContaining({ action: 'audit.summary_read', deviceId: fixture.receiverDeviceId }),
    ]);
    const summary = await read('summary', ownerToken);
    expect(summary.json().totals).toMatchObject({ denied: 1, failure: 0 });
  });

  it('rejeita cursores fora do bigint e parâmetros de outra clínica', async () => {
    built = await buildDeterministicTestApp();
    const ownerToken = await token();
    expect((await read('events?before=9223372036854775808', ownerToken)).statusCode).toBe(400);
    expect((await read(`events?clinicId=${fixture.otherClinicId}`, ownerToken)).statusCode).toBe(
      400,
    );
  });

  it('autoriza a consulta apenas se o evento for gravado', async () => {
    const auditRepository = new MemoryAuditRepository();
    const record = auditRepository.record.bind(auditRepository);
    auditRepository.record = async (event) => {
      if (event.action.startsWith('audit.')) throw new Error('audit storage unavailable');
      await record(event);
    };
    built = await buildDeterministicTestApp({ auditRepository });
    const ownerToken = await token();
    for (const path of ['events', 'summary']) {
      const result = await read(path, ownerToken);
      expect(result.statusCode).toBe(503);
      expect(result.json()).not.toHaveProperty('items');
      expect(result.json()).not.toHaveProperty('totals');
    }
  });

  it('gera correlação interna e expõe apenas a projeção de auditoria', async () => {
    built = await buildDeterministicTestApp();
    const ownerToken = await token();
    const fakeRequestId = 'client-provided-correlation';
    const summary = await read('summary', ownerToken, { 'request-id': fakeRequestId });
    expect(summary.statusCode).toBe(200);
    const event = (await read('events?limit=1', ownerToken)).json().items[0];
    expect(Object.keys(event).sort()).toEqual([
      'action',
      'createdAt',
      'deviceId',
      'id',
      'requestId',
      'result',
    ]);
    expect(event.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(event)).not.toContain(fakeRequestId);
  });
});
