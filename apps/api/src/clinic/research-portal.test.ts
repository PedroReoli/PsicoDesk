// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';
import { researchInput, nextResearch, type ResearchSnapshot } from './research.js';

it('cadastra, registra parecer e acompanha a conferência sem consultar pacientes', async () => {
  document.body.innerHTML = '<main id="app"></main>';
  let access = 'write';
  let stale = false;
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
    if (url.startsWith('./api/research/reviews?')) {
      if (access === 'none') return Response.json({ message: 'Acesso negado' }, { status: 403 });
      const q = new URL(url, 'https://example.test/').searchParams;
      const latest = events[0]!;
      const reviewOn = latest.opinion!.reviewOn!;
      const due = reviewOn <= q.get('through')!;
      return Response.json({
        totals: { overdue: due ? 1 : 0, today: 0, upcoming: 0 },
        items: due
          ? [{ id: latest.id, protocolId, ...latest.plan, reviewOn, timing: 'overdue' }]
          : [],
        next: null,
      });
    }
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
    if (stale && url.includes('protocolId')) {
      stale = false;
      return Response.json({
        items: [{ ...events[0], id: crypto.randomUUID(), status: 'suspended' }],
      });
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
    await click('Agenda de conferências');
    expect(document.querySelector('.research-counts')?.textContent).toContain('1Em atraso');
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('.research-review')?.textContent).not.toContain(
      'Guarda restrita',
    );
    const horizon = document.querySelector<HTMLSelectElement>('.research-agenda select')!;
    horizon.value = '7';
    horizon.dispatchEvent(new Event('change'));
    await tick();
    const q = new URL(requests.at(-1)!, 'https://example.test').searchParams;
    expect(Date.parse(q.get('through')!) - Date.parse(q.get('asOf')!)).toBe(7 * 86400000);
    stale = true;
    await click('Registrar conferência');
    expect(document.body.textContent).toContain('O protocolo mudou');
    expect(document.querySelector('[name=reviewOn]')).toBeNull();
    await click('Registrar conferência');
    fill({ occurredOn: '2025-02-01', reason: 'Documentos conferidos', reviewOn: '2099-01-01' });
    expect(document.querySelector<HTMLInputElement>('[name=reviewOn]')!.min).toBe('2025-02-02');
    await click('Salvar registro');
    expect(document.body.textContent).toContain('Nenhuma conferência prevista');
    await click('Voltar aos protocolos');
    expect(events[0]?.opinion?.reference).toBe('Parecer externo');
    expect(document.body.textContent).toContain('Conferência prevista para 01/01/2099');
    access = 'read';
    await click('Pesquisa');
    expect(document.body.textContent).not.toContain('Cadastrar protocolo');
    expect(document.body.textContent).not.toContain('Registrar suspensão');
    await click('Histórico');
    expect(document.querySelectorAll('article')).toHaveLength(3);
    events[0]!.opinion!.reviewOn = '2025-02-01';
    await click('Agenda de conferências');
    expect(document.querySelector('.research-review')).not.toBeNull();
    expect(document.body.textContent).not.toContain('Registrar conferência');
    access = 'none';
    await click('Agenda de conferências');
    expect(document.body.textContent).toContain('Acesso à pesquisa encerrado');
    expect(document.querySelector('.research-agenda')).toBeNull();
    expect(requests.every((url) => url === './api/me' || url.startsWith('./api/research'))).toBe(
      true,
    );
  } finally {
    window.dispatchEvent(new Event('pagehide'));
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  }
});
