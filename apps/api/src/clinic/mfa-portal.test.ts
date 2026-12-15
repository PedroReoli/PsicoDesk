// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

it('configura segundo fator mesmo sem módulos e exibe códigos uma vez', async () => {
  document.body.innerHTML = '<main id="app"></main>';
  const user = {
    id: crypto.randomUUID(),
    name: 'Joana',
    clinicName: 'Exemplo',
    owner: false,
    permissions: {},
    mfaEnabled: false,
  };
  const calls: object[] = [];
  const secret = 'A'.repeat(32);
  vi.stubGlobal('fetch', async (url: string, config: RequestInit) => {
    if (url === './api/me') return Response.json(user);
    calls.push(JSON.parse(String(config.body)));
    if (url === './api/mfa/start') return Response.json({ secret });
    if (url === './api/mfa/confirm') return Response.json({ recoveryCodes: ['b'.repeat(32)] });
    return new Response(null, { status: 204 });
  });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  async function click(label: string) {
    const button = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === label,
    );
    expect(button, label).toBeDefined();
    button!.click();
    await tick();
  }
  const fill = (name: string, value: string) => {
    document.querySelector<HTMLInputElement>('[name="' + name + '"]')!.value = value;
  };
  try {
    await import('../../clinic-web/app.js');
    await tick();
    await click('Segurança da conta');
    fill('password', 'senha fictícia');
    await click('Configurar autenticador');
    expect(document.querySelector('code')?.textContent).toBe(secret);
    fill('code', '012345');
    await click('Confirmar ativação');
    expect(document.body.textContent).not.toContain(secret);
    expect(document.querySelector('code')?.textContent).toBe('b'.repeat(32));
    await click('Guardei os códigos. Voltar ao login');
    expect(document.querySelector('code')).toBeNull();
    fill('username', 'teste');
    fill('clinicId', user.id);
    fill('password', 'senha fictícia');
    fill('factor', '012346');
    await click('Entrar');
    expect(calls).toEqual([
      { password: 'senha fictícia' },
      { code: '012345' },
      { username: 'teste', clinicId: user.id, password: 'senha fictícia', factor: '012346' },
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});
