// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

it('revisa impacto, preserva o formulário no conflito e mostra versões anteriores sem interpretar HTML', async () => {
  document.body.innerHTML = '<main id="app"></main>';
  const membership = 'a'.repeat(64);
  const accounts = { active: 1, pending: 0, inactive: 0 };
  const permissions = {
    patients: 'read',
    schedule: 'none',
    records: 'read',
    billing: 'none',
    documents: 'none',
    reports: 'none',
    team: 'none',
  };
  const role = {
    id: 'cargo',
    name: 'Assistência',
    version: 2,
    linkedPatientsOnly: true,
    permissions,
  };
  const urls: string[] = [];
  let saved;
  let owner = true;
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    urls.push(url);
    if (url === './api/me')
      return Response.json({
        id: 'user',
        name: 'Ana',
        clinicName: 'Clínica',
        owner,
        permissions: { team: 'read' },
      });
    if (url === './api/team') return Response.json({ roles: [role], staff: [] });
    if (url.endsWith('/impact'))
      return Response.json({
        version: 2,
        membership,
        accounts,
        staff: [{ id: 'id', name: '<img src=x>', username: 'ana', active: true, pending: false }],
      });
    if (url.includes('/history')) {
      const older = url.endsWith('?before=42');
      const change = older
        ? null
        : {
            version: 2,
            previous: role,
            current: {
              linkedPatientsOnly: true,
              permissions: { ...permissions, records: 'write' },
            },
            accounts,
            renamed: false,
          };
      return Response.json({
        items: [{ createdAt: '2026-01-01T12:00:00Z', staffName: 'Titular', change }],
        next: older ? null : '42',
      });
    }
    if (options.method === 'PUT') {
      saved = JSON.parse(String(options.body));
      return Response.json({ message: 'Equipe alterada.' }, { status: 409 });
    }
    throw new Error(url);
  });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  async function click(label: string) {
    const target = [...document.querySelectorAll('button')].find((b) => b.textContent === label);
    expect(target, label).toBeDefined();
    target!.click();
    await tick();
  }
  function select(key: string, value: string) {
    const input = document.querySelector<HTMLSelectElement>('select[name=' + key + ']')!;
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  try {
    await import('../../clinic-web/app.js');
    await tick();
    await click('Editar cargo');
    expect(document.body.textContent).toContain('Ativas · 1');
    expect(document.querySelector('img')).toBeNull();
    select('scope', 'all');
    select('careReports', 'write');
    select('research', 'read');
    const preview = document.querySelector('.role-summary')!;
    expect(preview.textContent).toContain('Pesquisa · Sem acesso → Só leitura');
    expect(preview.textContent).toContain('Relatórios clínicos exigem');
    expect(preview.textContent).toContain('Pacientes vinculados → Toda a clínica');
    expect(saved).toBeUndefined();
    await click('Salvar cargo');
    expect(saved).toEqual({
      name: role.name,
      version: 2,
      expectedMembership: membership,
      linkedPatientsOnly: false,
      permissions: { ...permissions, careReports: 'write', research: 'read' },
    });
    expect(document.body.textContent).toContain('Equipe alterada.');
    expect(preview.isConnected).toBe(true);
    await click('Atualizar equipe');
    await click('Histórico de permissões');
    expect(document.querySelector('.role-summary')?.textContent).toContain(
      'Prontuários · Só leitura → Leitura e edição',
    );
    await click('Carregar versões anteriores');
    expect(urls.at(-1)).toBe('./api/roles/cargo/history?before=42');
    expect(document.body.textContent).toContain('Registro anterior');
    owner = false;
    await click('Equipe e cargos');
    expect(document.body.textContent).not.toMatch(
      /Histórico de permissões|Editar cargo|Criar cargo/,
    );
  } finally {
    window.dispatchEvent(new Event('pagehide'));
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  }
});
