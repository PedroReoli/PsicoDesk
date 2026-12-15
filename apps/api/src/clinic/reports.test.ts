// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { reportInput } from './schema.js';
import nutrition from './fixtures/nutrition.json' with { type: 'json' };
import medicalDraft from './fixtures/medical.json' with { type: 'json' };
import { diagnosisGrant, catalog, encounterIssue } from '../../clinic-web/care.js';
import { reportWorkspace } from '../../clinic-web/reports.js';

it('mantém a minuta revisada isolada do restante da tela e registra entrega externa', async () => {
  const root = document.createElement('div');
  document.body.append('Conteúdo que não deve ser impresso', root);
  const style = document.createElement('style');
  style.textContent = '.hl-print { --hl-isolated: ready; }';
  document.head.append(style);
  const rows: any[] = [];
  const save = vi.fn(async (input: any) => {
    const previous = rows[0];
    if (previous) previous.superseded = true;
    rows.unshift({
      ...previous,
      ...input,
      id: input.requestId,
      version: 1,
      superseded: false,
      author: 'Joana · CRP fictício',
      patient: 'Exemplo',
      createdAt: new Date().toISOString(),
    });
  });
  const print = vi.fn(async () => rows[0]);
  let printed = '';
  const dialog = vi.spyOn(window, 'print').mockImplementation(() => {
    printed = document.querySelector('.hl-print')?.textContent ?? '';
  });
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const click = async (label: string) => {
    const button = [...root.querySelectorAll('button')].find(
      (b) => b.textContent === label && !b.closest('[hidden]'),
    );
    expect(button, label).toBeDefined();
    button!.click();
    await tick();
  };
  const input = (name: string) => root.querySelector<HTMLInputElement>('[name="' + name + '"]')!;
  try {
    reportWorkspace(root, {
      discipline: 'Psicologia',
      canWrite: true,
      list: async () => ({ items: rows }),
      save,
      print,
    });
    await tick();
    await click('Preparar relatório');
    expect(root.textContent).not.toContain('Laudo fonoaudiológico');
    input('title').value = 'Relatório psicológico';
    input('title').dispatchEvent(new Event('change'));
    expect(root.textContent).toContain('Descrição da demanda');
    for (const key of ['requester', 'recipient', 'purpose', 'place'])
      input(key).value = 'Exemplo sintético';
    input('body').value = 'Síntese de teste · <b>literal</b>';
    await click('Salvar minuta');
    expect(save).not.toHaveBeenCalled();
    input('validity').value = 'Validade definida para o teste';
    input('title').value = 'Parecer psicológico';
    input('title').dispatchEvent(new Event('change'));
    expect(input('validity').disabled).toBe(true);
    input('title').value = 'Relatório psicológico';
    input('title').dispatchEvent(new Event('change'));
    expect(input('validity').value).toBe('Validade definida para o teste');
    await click('Salvar minuta');
    expect(root.querySelector('b')).toBeNull();
    expect(root.textContent).not.toContain('Imprimir minuta');
    await click('Revisar');
    await click('Confirmar revisão');
    expect(save).toHaveBeenCalledTimes(1);
    input('confirmed').checked = true;
    await click('Confirmar revisão');
    await click('Imprimir minuta');
    expect(dialog).toHaveBeenCalledTimes(1);
    expect(printed).toContain('MINUTA SEM ASSINATURA');
    expect(printed).toContain('Síntese de teste');
    expect(printed).toContain('Validade definida para o teste');
    expect(printed).not.toContain('não deve ser impresso');
    expect(document.querySelector('.hl-print')).toBeNull();
    await click('Registrar entrega');
    for (const key of ['receivedBy', 'authority', 'reference', 'feedback'])
      input(key).value = 'Teste confirmado';
    input('confirmed').checked = true;
    await click('Registrar entrega');
    expect(save).toHaveBeenCalledTimes(2);
    const select = input('interviewStatus');
    select.value = 'Realizada';
    select.dispatchEvent(new Event('change'));
    input('participants').value = 'Participante oculto';
    expect(input('occurredAt').required).toBe(true);
    select.value = 'Impossibilitada';
    select.dispatchEvent(new Event('change'));
    input('reason').value = 'Impossibilidade documentada';
    await click('Registrar entrega');
    expect(rows[0].delivery.interview).toEqual({
      status: 'prevented',
      reason: 'Impossibilidade documentada',
    });
    expect(root.textContent).toContain('Entrevista impossibilitada');
    expect(JSON.stringify(rows)).not.toContain('Participante oculto');
    expect(rows[0].delivery.reference).toBe('Teste confirmado');
    expect(rows[0].previousId).toBe(rows[1].id);
    expect(root.textContent).toContain('Entrega registrada');
    expect(root.textContent).not.toContain('Imprimir minuta');
  } finally {
    dialog.mockRestore();
    document.body.replaceChildren();
    style.remove();
  }
});

it('separa a minuta do plano, mantém refeições ao revisar e limpa conteúdo após perda de acesso', async () => {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const rows: object[] = [];
  const save = vi.fn(async (raw: object) => {
    const input = reportInput.parse(raw);
    rows.unshift({
      ...rows[0],
      ...input,
      id: input.requestId,
      version: 1,
      patient: 'Exemplo',
      author: 'Nutricionista',
      createdAt: new Date().toISOString(),
    });
  });
  const list = vi.fn(async () => ({ items: rows }));
  const click = async (label: string) => {
    const b = [...root.querySelectorAll('button')].find(
      (el) => el.textContent === label && !el.closest('[hidden]'),
    );
    expect(b, label).toBeDefined();
    b!.click();
    await vi.waitFor(() => expect(root.hasAttribute('aria-busy')).toBe(false));
  };
  const control = (name: string) => root.querySelector<HTMLInputElement>('[name=' + name + ']')!;
  const fill = (host: Element, source: Record<string, string>) => {
    for (const [key, value] of Object.entries(source))
      host.querySelector<HTMLInputElement>('[data-plan=' + key + ']')!.value = value;
  };
  reportWorkspace(root, {
    discipline: 'Nutrição',
    canWrite: true,
    list,
    save,
    print: async () => rows[0],
  });
  await vi.waitFor(() => expect(root.hasAttribute('aria-busy')).toBe(false));
  await click('Preparar plano alimentar');
  for (const name of ['requester', 'recipient', 'purpose', 'place', 'body'])
    control(name).value = 'Texto para destinatário autorizado';
  const { meals, ...fields } = nutrition;
  fill(root, fields);
  await click('Adicionar refeição');
  await click('Adicionar refeição');
  await click('Remover refeição');
  root.querySelectorAll('.hl-plan fieldset').forEach((el, i) => fill(el, meals[i]!));
  const select = control('title');
  select.value = 'Relatório nutricional';
  select.dispatchEvent(new Event('change'));
  expect(control('body').value).toBe('');
  expect(root.querySelector('fieldset')!.disabled).toBe(true);
  select.value = 'Plano alimentar';
  select.dispatchEvent(new Event('change'));
  await click('Salvar minuta');
  expect(save).toHaveBeenCalledTimes(1);
  expect(rows[0]).toMatchObject({ draft: { nutrition } });
  expect(root.querySelector('.hl-sheet')!.textContent).toContain('Alternativa sintética');
  expect(root.querySelector('img')).toBeNull();
  await click('Criar nova versão');
  expect(root.querySelectorAll('[data-plan=portions]')).toHaveLength(2);
  expect(root.querySelector<HTMLInputElement>('[data-plan=time]')!.value).toBe('09:15');
  await click('Cancelar');
  await click('Revisar');
  control('confirmed').checked = true;
  await click('Confirmar revisão');
  const style = document.createElement('style');
  style.textContent = readFileSync('clinic-web/reports.css', 'utf8');
  document.head.append(style);
  let printed = '';
  const dialog = vi.spyOn(window, 'print').mockImplementation(() => {
    printed = document.querySelector('.hl-print')?.textContent ?? '';
  });
  try {
    await click('Imprimir minuta');
    expect(dialog).toHaveBeenCalledOnce();
    for (const value of [
      'MINUTA SEM ASSINATURA',
      '24/05/2025 às 09:15',
      nutrition.energy,
      nutrition.macros,
      nutrition.micros,
      nutrition.consistency,
      nutrition.distribution,
      ...meals.flatMap((meal) => Object.values(meal).filter(Boolean)),
    ])
      expect(printed).toContain(value);
    expect(printed).not.toContain('Criar nova versão');
    expect(document.querySelector('.hl-print')).toBeNull();
  } finally {
    dialog.mockRestore();
    style.remove();
  }
  list.mockRejectedValueOnce({ status: 403, message: 'Acesso revogado' });
  await click('Atualizar relatórios');
  expect(root.textContent).toBe('Acesso revogado');
  root.remove();
});

it('limita a divulgação de diagnóstico à decisão específica vigente', () => {
  const grant = {
    id: '1',
    action: 'grant',
    purpose: 'diagnosis',
    recipient: 'Pessoa',
    scope: 'Escopo',
    decidedOn: '2025-01-01',
    expiresOn: null,
  };
  const check = (items: ({ id: string } & Record<string, unknown>)[]) =>
    diagnosisGrant(items, 'Pessoa', 'Escopo');
  expect(check([grant])?.id).toBe('1');
  for (const change of [
    { purpose: 'sharing' },
    { scope: 'Outro' },
    { recipient: 'Outro' },
    { expiresOn: '2025-02-02' },
    { decidedOn: '2999-01-01' },
  ])
    expect(check([{ ...grant, ...change }])).toBeUndefined();
  expect(check([{ ...grant, id: '2', action: 'decline' }, grant])).toBeUndefined();
  expect(check([{ id: '2', action: 'revoke', revokes: '1' }, grant])).toBeUndefined();
  const title = 'Retorno psiquiátrico';
  expect(catalog('Medicina').some((m) => m.title === title)).toBe(false);
  const model = catalog('Psiquiatria').find((m) => m.title === title)!;
  const fields = Object.fromEntries(model.fields.map((f) => [f, 'Teste sintético']));
  expect(
    encounterIssue(title, 'Presencial', { ...fields, 'Plataforma utilizada': '' }),
  ).toBeUndefined();
  expect(encounterIssue(title, 'Remoto', { ...fields, 'Exame do estado mental': '' })).toContain(
    'estado mental',
  );
});

it('confere autorização paginada, imprime só o documento e exige nova decisão de inclusão a cada versão', async () => {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const style = document.createElement('style');
  style.textContent = readFileSync('clinic-web/reports.css', 'utf8');
  document.head.append(style);
  const { medical, ...common } = medicalDraft;
  const grant = {
    id: medical.diagnosis.consentId,
    action: 'grant',
    purpose: 'diagnosis',
    recipient: common.recipient,
    scope: common.purpose,
    evidence: 'Termo confidencial',
    decidedOn: '2025-01-01',
  };
  const rows: object[] = [];
  const save = vi.fn(async (raw: object) => {
    const input = reportInput.parse(raw);
    rows.unshift({
      ...rows[0],
      ...input,
      id: input.requestId,
      version: 1,
      createdAt: new Date().toISOString(),
      patient: 'Pessoa',
      author: 'CRM-SP 00000',
    });
  });
  const consents = vi.fn(async (before?: string) =>
    before ? { items: [grant] } : { items: [], next: 'anterior' },
  );
  const ready = () => vi.waitFor(() => expect(root.hasAttribute('aria-busy')).toBe(false));
  const click = async (label: string) => {
    const button = [...root.querySelectorAll('button')].find(
      (el) => el.textContent === label && !el.closest('[hidden]'),
    );
    expect(button, label).toBeDefined();
    button!.click();
    await ready();
  };
  const field = (key: string) => root.querySelector<HTMLInputElement>('[name="' + key + '"]')!;
  let output = '';
  const dialog = vi.spyOn(window, 'print').mockImplementation(() => {
    output = document.querySelector('.hl-print')?.textContent ?? '';
  });
  try {
    reportWorkspace(root, {
      discipline: 'Medicina',
      canWrite: true,
      consents,
      list: async () => ({ items: rows }),
      save,
      print: async () => rows[0],
    });
    await ready();
    await click('Preparar relatório');
    field('title').value = common.title;
    field('title').dispatchEvent(new Event('change'));
    for (const [key, value] of Object.entries({ ...common, ...medical }))
      if (typeof value === 'string') field(key).value = value;
    field('identityChecked').checked = true;
    field('includeDiagnosis').click();
    await click('Consultar autorização');
    expect(consents).toHaveBeenCalledWith('anterior');
    expect(root.textContent).toContain(grant.evidence);
    field('diagnosisConfirmed').checked = true;
    field('diagnosisText').value = medical.diagnosis.text;
    await click('Salvar minuta');
    expect(rows[0]).toMatchObject({ draft: medicalDraft });
    await click('Revisar');
    field('confirmed').checked = true;
    await click('Confirmar revisão');
    await click('Imprimir minuta');
    expect(output).toContain(medical.diagnosis.text);
    expect(output).toContain(medical.contact);
    expect(output).not.toContain(grant.id);
    expect(output).not.toContain(grant.evidence);
    await click('Criar nova versão');
    expect(field('includeDiagnosis').checked).toBe(false);
    expect(field('diagnosisText').value).toBe('');
    expect(field('identityChecked').checked).toBe(false);
  } finally {
    dialog.mockRestore();
    style.remove();
    root.remove();
  }
});
