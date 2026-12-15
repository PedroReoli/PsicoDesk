// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

it('bloqueia ao retomar a aba e descarta o perfil pendente da sessão anterior', async () => {
  document.body.innerHTML = '<main id="app"></main>';
  vi.useFakeTimers();
  const profile = {
    id: crypto.randomUUID(),
    name: 'Profissional de teste',
    clinicName: 'Clínica',
    permissions: { patients: 'read' },
    idleMs: 60000,
    absoluteMs: 900000,
    sessionBinding: 'abc',
  };
  const pending = Promise.withResolvers<Response>();
  let reads = 0;
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    requests.push(url);
    if (url === './api/me' && ++reads === 1) return Response.json(profile);
    expect(new Headers(options.headers).get('X-Healthly-Session')).toBe('abc');
    if (url === './api/me') return pending.promise;
    return Response.json({ items: [] });
  });
  try {
    await import('../../clinic-web/app.js');
    await vi.advanceTimersByTimeAsync(0);
    expect(document.body.textContent).toContain(profile.name);
    expect(document.body.textContent).toContain('Bloqueio em menos');
    Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent === 'Segurança da conta')!
      .click();
    expect(reads).toBe(2);
    vi.setSystemTime(Date.now() + 61000);
    window.dispatchEvent(new Event('focus'));
    expect(document.body.textContent).toContain('Entre novamente');
    pending.resolve(Response.json(profile));
    await vi.advanceTimersByTimeAsync(0);
    expect(document.body.textContent).not.toContain(profile.name);
    expect(requests).not.toContain('./api/session/activity');
  } finally {
    window.dispatchEvent(new Event('pagehide'));
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  }
});
