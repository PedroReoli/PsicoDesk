// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

it('alterna entre prontuário e anotações sem misturar pesquisa, envio ou adendos', async () => {
  document.body.innerHTML = '<main id="app"></main>';
  const patientId = crypto.randomUUID();
  const user = {
    id: crypto.randomUUID(),
    name: 'Joana',
    clinicName: 'Clínica',
    owner: false,
    discipline: 'Psicologia',
    permissions: { patients: 'read', records: 'write', careReports: 'none' },
  };
  const notes: { id: string; createdAt: string; data: Record<string, string> }[] = [];
  const posts: string[] = [];
  const urls: string[] = [];
  const first = crypto.randomUUID(),
    second = crypto.randomUUID();
  const row = (id: string, body: string) => ({
    id,
    createdAt: new Date().toISOString(),
    data: {
      body,
      author: id === first ? 'Ana' : 'João',
      ...(id !== first && id !== second ? { amendmentOf: second } : {}),
    },
  });
  let revoked = false;
  const path = './api/patients/' + patientId;
  vi.stubGlobal('fetch', async (url: string, config: RequestInit) => {
    urls.push(url);
    if (url.startsWith(path + '/care-summary?')) return Response.json({ entry: null });
    if (url === path + '/encounters/' + first)
      return Response.json({
        id: first,
        createdAt: new Date().toISOString(),
        data: { patientId, body: 'Primeira evolução', author: 'Ana' },
      });
    if (revoked && url === path + '/encounters/' + second)
      return Response.json({ message: 'Sem vínculo' }, { status: 403 });
    if (url === path + '/encounters/' + second)
      return Response.json({
        id: second,
        createdAt: new Date().toISOString(),
        data: { patientId, body: 'Outro registro', author: 'João', amendmentOf: first },
      });
    if (url === path + '/restricted-notes/' + notes[1]?.id) return Response.json(notes[1]);
    if (url === path + '/encounters')
      return Response.json({ items: [row(first, 'Histórico recente')], next: first });
    if (url === path + '/encounters?before=' + first)
      return Response.json({ items: [row(second, 'Outro registro')], next: second });
    if (url === path + '/encounters?before=' + second)
      return Response.json({
        items: [
          row(
            crypto.randomUUID(),
            'Avaliação longitudinal · Encerramento fonoaudiológico · Suspensão',
          ),
        ],
      });
    if (url === './api/me') return Response.json(user);
    if (url === './api/care/patients')
      return Response.json({ items: [{ id: patientId, name: 'Exemplo' }] });
    if (config.body) {
      posts.push(url);
      const data = JSON.parse(String(config.body));
      notes.unshift({ id: data.requestId, createdAt: new Date().toISOString(), data });
      return Response.json({ id: data.requestId });
    }
    return Response.json({ items: url === path + '/restricted-notes' ? notes : [] });
  });
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const click = async (label: string) => {
    const button = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === label,
    );
    expect(button, label).toBeDefined();
    button!.click();
    await tick();
  };
  try {
    await import('../../clinic-web/app.js');
    await tick();
    await click('Prontuários');
    const picker = document.querySelector<HTMLSelectElement>('select[name=patient]')!;
    picker.value = patientId;
    picker.dispatchEvent(new Event('change'));
    await tick();
    const fullSearch = document.querySelector<HTMLInputElement>('input[type=search]')!;
    function filter(name: string, value: string) {
      const control = document.querySelector<HTMLInputElement | HTMLSelectElement>(
        '[name="' + name + '"]',
      )!;
      control.value = value;
      control.dispatchEvent(new Event('input'));
    }
    filter('query', 'adendo');
    expect(document.querySelectorAll('article.item:not([hidden])')).toHaveLength(0);
    await click('Limpar filtros');
    filter('author', 'joao');
    expect(document.querySelectorAll('article.item:not([hidden])')).toHaveLength(0);
    expect(document.body.textContent).toContain('entre os registros carregados');
    await click('Pesquisar em todo o histórico');
    expect(document.querySelectorAll('article.item:not([hidden])')).toHaveLength(2);
    expect(urls.join(' ')).not.toContain('joao');
    filter('from', '2031-03-01');
    filter('to', '2030-01-01');
    expect(document.body.textContent).toContain('A data inicial deve ser anterior');
    expect(document.querySelectorAll('article.item:not([hidden])')).toHaveLength(0);
    await click('Limpar filtros');
    fullSearch.value = 'avaliacao';
    fullSearch.dispatchEvent(new Event('input'));
    expect(document.querySelectorAll('article.item:not([hidden])')).toHaveLength(1);
    expect(document.body.textContent).toContain('Alergias e intolerâncias');
    expect(document.body.textContent).toContain('Medicamentos em uso');
    expect(urls).toContain(path + '/care-summary?kind=allergies');
    expect(urls).toContain(path + '/care-summary?kind=medications');
    expect(document.body.textContent).toContain('Avaliação longitudinal');
    expect(document.body.textContent).toContain('1 resultado(s) em todo o histórico');
    expect(urls.join(' ')).not.toContain('avaliacao');
    fullSearch.value = 'suspensao';
    fullSearch.dispatchEvent(new Event('input'));
    expect(document.querySelectorAll('article.item:not([hidden])')).toHaveLength(1);
    expect(document.querySelector('article.item:not([hidden])')?.textContent).toContain(
      'Encerramento fonoaudiológico',
    );
    expect(urls.join(' ')).not.toContain('suspensao');
    await click('Ver registro anterior');
    expect(urls).toContain(path + '/encounters/' + second);
    expect(document.querySelector('.prior-record')?.textContent).toContain('Outro registro');
    await click('Ver registro anterior');
    expect(document.querySelectorAll('.prior-record')).toHaveLength(2);
    expect(document.querySelector('.prior-record:last-child')?.textContent).toContain(
      'Primeira evolução',
    );
    expect(fullSearch.value).toBe('suspensao');
    expect(document.querySelectorAll('article.item:not([hidden])')).toHaveLength(1);
    await click('Fechar contexto');
    expect(document.querySelector('.prior-record')).toBeNull();
    revoked = true;
    await click('Ver registro anterior');
    expect(document.body.textContent).not.toContain('Avaliação longitudinal');
    expect(document.querySelector('article.item')).toBeNull();
    revoked = false;
    const again = document.querySelector<HTMLSelectElement>('select[name=patient]')!;
    again.value = patientId;
    again.dispatchEvent(new Event('change'));
    await tick();
    await click('Minhas anotações restritas');
    expect(document.body.textContent).not.toContain('Avaliação longitudinal');
    expect(document.body.textContent).not.toContain('Resumo clínico');
    await click('Nova anotação restrita');
    const text = 'Observação sintética confidencial';
    document.querySelector('textarea')!.value = text;
    await click('Salvar anotação restrita');
    expect(document.body.textContent).toContain(text);
    const query = document.querySelector<HTMLInputElement>('input[type=search]')!;
    query.value = 'inexistente';
    query.dispatchEvent(new Event('input'));
    expect(document.querySelector('article')!.hidden).toBe(true);
    query.value = 'sintetica';
    query.dispatchEvent(new Event('input'));
    expect(document.querySelector('article')!.hidden).toBe(false);
    await click('Adicionar adendo');
    document.querySelector('textarea')!.value = 'Complemento de teste';
    await click('Salvar anotação restrita');
    expect(notes[0]!.data.amendmentOf).toBe(notes[1]!.id);
    expect(document.querySelector('[name=author]')).toBeNull();
    filter('kind', 'amendment');
    expect(document.querySelectorAll('article.item:not([hidden])')).toHaveLength(1);
    expect(document.querySelector('article.item:not([hidden])')?.textContent).toContain(
      'Complemento de teste',
    );
    await click('Ver registro anterior');
    expect(urls).toContain(path + '/restricted-notes/' + notes[1]!.id);
    expect(document.querySelector('.prior-record')?.textContent).toContain(text);
    await click('Fechar contexto');
    filter('kind', 'original');
    expect(document.querySelector('article.item:not([hidden])')?.textContent).toContain(text);
    expect(posts).toEqual([path + '/restricted-notes', path + '/restricted-notes']);
    expect(document.body.textContent).not.toContain('Meus relatórios clínicos');
    user.permissions.careReports = 'read';
    await click('Voltar ao prontuário');
    expect(document.body.textContent).not.toContain(text);
    expect(document.querySelector<HTMLSelectElement>('select[name=kind]')?.value).toBe('');
    expect(document.querySelector<HTMLInputElement>('input[type=search]')!.value).toBe('');
    await click('Meus relatórios clínicos');
    expect(urls).toContain(path + '/care-reports');
    expect(document.body.textContent).not.toContain('Preparar relatório');
    user.permissions.careReports = 'write';
    await click('Voltar ao prontuário');
    await click('Meus relatórios clínicos');
    await click('Preparar relatório');
    expect(document.querySelector('select[name=title]')?.textContent).toContain(
      'Laudo psicológico',
    );
  } finally {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  }
});
