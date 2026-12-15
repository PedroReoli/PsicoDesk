// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';
import { researchInput, nextResearch, type ResearchSnapshot } from './research.js';

it('cadastra, registra parecer e acompanha a conferência sem consultar pacientes', async () => {
  document.body.innerHTML = '<main id="app"></main>';
  let access = 'write';
  const requests: string[] = [];
  const events: (ResearchSnapshot & { id: string; protocolId: string; createdAt: string })[] = [];
  const protocolId = crypto.randomUUID();
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    requests.push(url);
    if (url === './api/me')
      return Response.json({
        id: 'user',
        name: 'Ana',
        clinicName: 'Clínica',
        permissions: { research: access },
      });
    if (options.method === 'POST') {
      const data = researchInput.parse(JSON.parse(String(options.body)));
      const snapshot = nextResearch(data, 'Ana', events[0]);
      events.unshift({
        ...snapshot,
        id: data.requestId,
        protocolId,
        createdAt: new Date().toISOString(),
      });
      return Response.json({ id: data.requestId });
    }
    return Response.json({ items: url.includes('protocolId') ? events : events.slice(0, 1) });
  });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const click = async (name: string) => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === name);
    expect(btn, name).toBeDefined();
    btn!.click();
    await tick();
  };
  const fill = (values: Record<string, string>) => {
    for (const [key, value] of Object.entries(values)) {
      const input = document.querySelector<HTMLInputElement>('[name=' + key + ']')!;
      input.value = value;
      input.dispatchEvent(new Event('change'));
    }
  };
  try {
    await import('../../clinic-web/app.js');
    await tick();
    await click('Cadastrar protocolo');
    fill({
      occurredOn: '2025-01-01',
      title: '<img src=x>',
      revision: 'v1',
      investigator: 'Ana',
      institution: 'Clínica',
      purpose: 'Avaliação',
      dataPlan: 'Guarda restrita',
      consentPlan: 'TCLE registrado',
    });
    await click('Salvar registro');
    expect(document.querySelector('img')).toBeNull();
    expect(document.body.textContent).toContain('Aguardando parecer');
    await click('Registrar parecer favorável');
    fill({
      occurredOn: '2025-01-02',
      committee: 'Comitê',
      reference: 'Parecer externo',
      reviewOn: '2025-02-01',
    });
    await click('Salvar registro');
    expect(document.body.textContent).toContain('Conferência pendente');
    const search = document.querySelector<HTMLInputElement>('input[type=search]')!;
    search.value = 'inexistente';
    search.dispatchEvent(new Event('input'));
    expect(document.querySelector('article')!.hidden).toBe(true);
    search.value = 'clinica';
    search.dispatchEvent(new Event('input'));
    expect(document.querySelector('article')!.hidden).toBe(false);
    await click('Registrar conferência');
    fill({ occurredOn: '2025-02-01', reason: 'Documentos conferidos', reviewOn: '2099-01-01' });
    await click('Salvar registro');
    expect(events[0]?.opinion?.reference).toBe('Parecer externo');
    expect(document.body.textContent).toContain('Conferência prevista para 01/01/2099');
    access = 'read';
    await click('Pesquisa');
    expect(document.body.textContent).not.toContain('Cadastrar protocolo');
    expect(document.body.textContent).not.toContain('Registrar suspensão');
    await click('Histórico');
    expect(document.querySelectorAll('article')).toHaveLength(3);
    expect(requests.every((url) => url === './api/me' || url.startsWith('./api/research'))).toBe(
      true,
    );
  } finally {
    window.dispatchEvent(new Event('pagehide'));
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  }
});
