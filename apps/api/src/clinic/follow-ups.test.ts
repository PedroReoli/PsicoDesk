// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';
import { goalState } from './care-goals.js';
import { examState } from './exam.js';
import { followUpInput } from './schema.js';
import { followUpBoard } from '../../clinic-web/follow-ups.js';

it('mostra atrasos, reatribui, conclui e ordena as versões antes de revalidar o acesso', async () => {
  const root = document.createElement('div');
  document.body.append(root);
  const first = {
    id: 'v1',
    taskId: 'v1',
    patientId: 'p',
    patient: 'Pessoa',
    kind: 'exam',
    action: 'create',
    description: '<img src=x>',
    assignee: 'Profissional',
    assigneeId: 'old',
    available: false,
    dueDate: '2001-02-01',
    state: 'open',
    version: 1,
    author: 'Equipe',
    createdAt: new Date().toISOString(),
  };
  const versions = [first];
  let denied = false;
  const list = vi.fn(async (query: Record<string, string | undefined>) => {
    if (denied) throw Object.assign(new Error('Sem acesso'), { status: 403 });
    return { items: query.taskId ? versions : versions.slice(-1) };
  });
  const save = vi.fn(async (id: string, data: object) => {
    const input = data as { action: string; requestId: string };
    versions.push({
      ...first,
      ...versions.at(-1),
      ...input,
      id: input.requestId,
      available: true,
      version: versions.length + 1,
      state: input.action === 'done' ? 'done' : 'open',
    });
  });
  const bridge = {
    patientId: 'p',
    patientName: 'Pessoa',
    userId: 'new',
    list,
    save,
    team: async () => [{ id: 'new', name: 'Equipe' }],
    openPatient: vi.fn(),
  };
  const ready = async () => vi.waitFor(() => expect(root.hasAttribute('aria-busy')).toBe(false));
  const click = async (label: string) => {
    const button = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === label);
    expect(button).toBeDefined();
    button?.click();
    await ready();
  };
  followUpBoard(root, { ...bridge, canWrite: true });
  await ready();
  expect(root.textContent).toContain('Em atraso');
  expect(root.textContent).toContain('Responsável sem acesso');
  expect(root.querySelector('img')).toBeNull();
  expect(root.textContent).not.toContain('Concluir');
  await click('Atualizar ou reatribuir');
  root.querySelector<HTMLSelectElement>('[name=assigneeId]')!.value = 'new';
  root.querySelector('textarea')!.value = 'Assumo o acompanhamento';
  await click('Salvar');
  expect(save).toHaveBeenCalledWith(
    'p',
    expect.objectContaining({ previousId: 'v1', assigneeId: 'new' }),
  );
  await click('Concluir');
  root.querySelector('textarea')!.value = 'Retorno registrado';
  await click('Salvar');
  expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'closed' }));
  await click('Histórico');
  expect(root.querySelector('article strong')?.textContent).toContain('Concluída · versão 3');
  denied = true;
  await click('Voltar à lista');
  expect(root.querySelector('article')).toBeNull();
  expect(root.textContent).toContain('Sem acesso');
  denied = false;
  versions.splice(1);
  followUpBoard(root, { ...bridge, canWrite: false });
  await ready();
  expect(root.textContent).toContain('Histórico');
  expect(root.textContent).not.toMatch(/Nova pendência|Atualizar ou reatribuir|Cancelar pendência/);
  root.remove();
});

it('mantém o encaminhamento aberto até o aceite e a contrarreferência', async () => {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const events: Record<string, unknown>[] = [];
  const save = vi.fn(async (_patient: string, data: object) => {
    const input = data as Record<string, unknown>;
    events.push({
      ...events.at(-1),
      ...input,
      patientId: 'p',
      patient: 'Pessoa',
      id: input.requestId,
      taskId: events[0]?.taskId ?? input.requestId,
      assignee: 'Joana',
      available: true,
      author: 'Joana',
      accepted: input.action !== 'create',
      state: input.action === 'done' ? 'done' : 'open',
      version: events.length + 1,
      createdAt: new Date().toISOString(),
    });
  });
  followUpBoard(root, {
    patientId: 'p',
    patientName: 'Pessoa',
    canWrite: true,
    userId: 'j',
    openPatient: vi.fn(),
    team: async () => [{ id: 'j', name: 'Joana' }],
    list: async (q) => ({ items: q.taskId ? events : events.slice(-1) }),
    save,
  });
  const ready = () => vi.waitFor(() => expect(root.hasAttribute('aria-busy')).toBe(false));
  const click = async (text: string) => {
    const button = [...root.querySelectorAll('button')].find((b) => b.textContent === text);
    expect(button, text).toBeDefined();
    button!.click();
    await ready();
  };
  const set = (key: string, v: string) => {
    const input = root.querySelector<HTMLInputElement>('[name=' + key + ']')!;
    input.value = v;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  await ready();
  await click('Nova pendência');
  set('kind', 'referral');
  set('description', 'Avaliação solicitada');
  expect(root.querySelector('form')!.checkValidity()).toBe(false);
  set('destination', '<img src=x>');
  await click('Salvar');
  expect(root.textContent).toContain('Aguardando aceite');
  expect(root.querySelector('img')).toBeNull();
  await click('Assumir acompanhamento');
  set('progress', 'Contato inicial');
  await click('Salvar');
  expect(events[1]?.action).toBe('accept');
  await click('Registrar contrarreferência');
  set('source', 'Serviço externo');
  set('receivedOn', '2025-01-02');
  set('progress', 'Retorno discutido');
  set('continuity', 'Equipe fará contato');
  await click('Salvar');
  expect(save).toHaveBeenLastCalledWith(
    'p',
    expect.objectContaining({
      action: 'done',
      reply: {
        source: 'Serviço externo',
        receivedOn: '2025-01-02',
        continuity: 'Equipe fará contato',
      },
    }),
  );
  expect(events[2]).not.toHaveProperty('source');
  await click('Histórico');
  expect(root.textContent).toContain('Aceite registrado');
  expect(root.textContent).toContain('Equipe fará contato');
  root.remove();
});

it('agrupa encaminhamentos de todas as páginas sem contar duas versões da mesma tarefa', async () => {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const row = {
    kind: 'referral',
    patientId: 'p',
    patient: 'Paciente',
    description: 'Avaliação',
    destination: 'Serviço',
    assignee: 'Equipe',
    available: true,
    dueDate: '2020-01-01',
    state: 'open',
    version: 1,
    accepted: false,
  };
  const list = vi.fn(async (q: Record<string, string | undefined>) => {
    if (q.state === 'closed')
      return {
        items: [
          {
            ...row,
            taskId: 'b',
            version: 3,
            state: 'done',
            reply: {
              source: 'Serviço de teste',
              receivedOn: '2020-01-01',
              continuity: 'Retorno em equipe',
            },
          },
        ],
      };
    if (q.after)
      return {
        items: [
          { ...row, taskId: 'b', accepted: true },
          { ...row, taskId: 'c', accepted: true },
        ],
      };
    return {
      items: [
        { ...row, taskId: 'a' },
        { ...row, kind: 'exam', taskId: 'd' },
      ],
      next: 'page2',
    };
  });
  followUpBoard(root, {
    userId: 'user',
    canWrite: false,
    list,
    openPatient: vi.fn(),
    save: vi.fn(),
    team: vi.fn(),
  });
  const ready = () => vi.waitFor(() => expect(root.hasAttribute('aria-busy')).toBe(false));
  await ready();
  const select = root.querySelector<HTMLSelectElement>('[name=state]')!;
  select.value = 'referrals';
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await ready();
  expect(root.textContent).toContain('Encaminhamentos · 3');
  expect(root.textContent).toContain('Sem aceite · 1');
  expect(root.textContent).toContain('Aguardando resposta · 1');
  expect(root.textContent).toContain('Em atraso · 2');
  const btn = [...root.querySelectorAll('button')].find(
    (node) => node.textContent === 'Com contrarreferência · 1',
  )!;
  btn.click();
  await ready();
  expect(root.textContent).toContain('Retorno em equipe');
  expect(root.querySelectorAll('article')).toHaveLength(1);
  root.remove();
});

async function mountClinicalTask() {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const user = crypto.randomUUID();
  const events: Record<string, unknown>[] = [];
  const save = vi.fn(async (_patient: string, data: object) => {
    const input = followUpInput.parse(data);
    events.push({
      ...events.at(-1),
      ...input,
      ...examState(input, events.at(-1) ?? {}, 'Joana'),
      ...goalState(input, events.at(-1) ?? {}, 'Joana'),
      patientId: 'p',
      patient: 'Pessoa',
      id: input.requestId,
      taskId: events[0]?.taskId ?? input.requestId,
      assignee: 'Joana',
      available: true,
      author: 'Joana',
      accepted: input.action !== 'create',
      state: input.action === 'done' ? 'done' : 'open',
      version: events.length + 1,
      createdAt: new Date().toISOString(),
    });
  });
  followUpBoard(root, {
    patientId: 'p',
    patientName: 'Pessoa',
    canWrite: true,
    userId: user,
    openPatient: vi.fn(),
    team: async () => [{ id: user, name: 'Joana' }],
    list: async (q) => ({
      items: q.taskId
        ? events
        : events.slice(-1).filter((v) => (v.state === 'open') === (q.state === 'open')),
    }),
    save,
  });
  const ready = () => vi.waitFor(() => expect(root.hasAttribute('aria-busy')).toBe(false));
  const click = async (text: string) => {
    const button = [...root.querySelectorAll('button')].find((b) => b.textContent === text);
    expect(button, text).toBeDefined();
    button!.click();
    await ready();
  };
  const set = (key: string, v: string) => {
    const input = root.querySelector<HTMLInputElement>('[name=' + key + ']')!;
    input.value = v;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  await ready();
  await click('Nova pendência');

  return { root, click, set, events, ready };
}

it('acompanha o exame até a comunicação e preserva a revisão no painel', async () => {
  const { root, click, set, events, ready } = await mountClinicalTask();
  set('kind', 'exam');
  set('requestedOn', '2025-01-01');
  set('description', 'Exame sintético');
  await click('Salvar');
  set('state', 'exams');
  await ready();
  expect(root.textContent).toContain('Aguardando resultado · 1');
  await click('Registrar recebimento');
  set('receivedOn', '2025-01-02');
  set('source', 'Serviço de teste');
  set('reference', '<img src=x>');
  set('progress', 'Identificação conferida');
  await click('Salvar');
  expect(root.textContent).toContain('Aguardando revisão · 1');
  expect(root.querySelector('img')).toBeNull();
  await click('Registrar revisão');
  set('reviewedOn', '2025-01-03');
  set('progress', 'Plano de teste');
  await click('Salvar');
  expect(root.textContent).toContain('Comunicação pendente · 1');
  await click('Registrar tentativa sem comunicação');
  set('attemptedOn', '2025-01-03');
  set('channel', 'Canal anterior');
  set('reason', 'unconfirmed');
  set('nextOn', '2025-01-05');
  set('progress', 'Confirmar identidade');
  await click('Salvar');
  expect(root.textContent).toContain('Identidade não confirmada');
  expect(root.textContent).toContain('Última tentativa com equipe acionada · 0');
  await click('Registrar laudo retificado');
  set('source', 'Laboratório');
  set('reference', 'Retificação');
  set('receivedOn', '2025-01-03');
  set('progress', 'Substituição do laudo');
  await click('Salvar');
  expect(root.textContent).toContain('Aguardando revisão · 1');
  expect(root.textContent).not.toContain('Plano de teste');
  expect(root.textContent).not.toContain('Canal anterior');
  expect(root.textContent).toContain('Contato previsto até hoje · 0');
  await click('Registrar revisão');
  set('reviewedOn', '2025-01-03');
  set('progress', 'Plano atualizado');
  await click('Salvar');
  await click('Registrar tentativa sem comunicação');
  set('attemptedOn', '2025-01-04');
  set('channel', 'Telefone');
  set('reason', 'unanswered');
  set('escalatedTo', 'Equipe de referência');
  set('nextOn', '2025-01-05');
  set('progress', 'Repetir contato');
  await click('Salvar');
  expect(root.textContent).toContain('Contato previsto até hoje · 1');
  expect(root.textContent).toContain('Última tentativa com equipe acionada · 1');
  expect(root.textContent).toContain('Tentativas sem comunicação · 1');
  expect(root.textContent).toContain('Comunicação pendente · 1');
  await click('Registrar comunicação');
  set('communicatedOn', '2025-01-02');
  expect(
    root.querySelector<HTMLInputElement>('[name=communicatedOn]')!.validity.rangeUnderflow,
  ).toBe(true);
  set('communicatedOn', '2025-01-04');
  set('recipient', 'Paciente');
  set('channel', 'Consulta');
  set('progress', 'Retorno combinado');
  await click('Salvar');
  await click('Comunicados · 1');
  expect(root.textContent).toContain('Plano atualizado');
  expect(root.textContent).toContain('Paciente · Consulta');
  expect(events).toHaveLength(8);
  expect(root.textContent).toContain('Contato previsto até hoje · 0');
  root.remove();
});

it('distingue avaliações em andamento e encerramentos no painel de metas', async () => {
  const { root, click, set, events, ready } = await mountClinicalTask();
  set('kind', 'goal');
  set('description', 'Participar da atividade');
  set('agreedOn', '2024-12-01');
  set('dueDate', '2024-12-30');
  set('priority', 'Escolha do paciente');
  set('indicator', 'Atividades por mês');
  set('baseline', 'Nenhuma');
  set('target', 'Duas');
  set('actions', 'Definir agenda');
  await click('Salvar');
  set('state', 'goals');
  await ready();
  expect(root.textContent).toContain('Sem avaliação · 1');
  await click('Reavaliar meta');
  set('assessedOn', '2024-12-30');
  set('outcome', 'progressing');
  set('observed', 'Uma atividade');
  set('progress', 'Praticar com apoio');
  set('dueDate', '2025-01-15');
  await click('Salvar');
  expect(root.textContent).toContain('Em progresso · 1');
  expect(root.textContent).toContain('Revisão atrasada · 1');
  await click('Encerrar meta');
  set('assessedOn', '2025-01-15');
  set('outcome', 'partial');
  set('observed', 'Uma atividade com apoio');
  set('progress', 'Acordada nova meta');
  await click('Salvar');
  await click('Parcialmente atingida · 1');
  expect(root.textContent).toContain('avaliação 2');
  await click('Histórico');
  const rows = root.querySelectorAll('tbody tr');
  expect(rows).toHaveLength(3);
  expect(rows[0]?.textContent).toContain('Ponto de partida');
  expect(rows[1]?.textContent).toContain('Em progresso');
  expect(rows[2]?.textContent).toContain('Parcialmente atingida');
  expect(root.textContent).toContain('Praticar com apoio');
  expect(root.textContent).toContain('Acordada nova meta');
  expect(events).toHaveLength(3);
  root.remove();
});

it('mantém o período entre páginas e painéis e não mistura a fila de reatribuição com minhas pendências', async () => {
  const root = document.createElement('div');
  document.body.append(root);
  const list = vi.fn(async (q: Record<string, string | undefined>) => ({
    items: [],
    next: q.after ? null : 'cursor',
  }));
  followUpBoard(root, {
    userId: 'current',
    canWrite: false,
    list,
    save: vi.fn(),
    openPatient: vi.fn(),
    team: vi.fn(),
  });
  const ready = () => vi.waitFor(() => expect(root.hasAttribute('aria-busy')).toBe(false));
  async function change(name: string, value: string) {
    const input = root.querySelector<HTMLInputElement>('[name=' + name + ']')!;
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await ready();
  }
  async function click(label: string) {
    [...root.querySelectorAll('button')].find((button) => button.textContent === label)!.click();
    await ready();
  }
  await ready();
  await change('mine', 'true');
  await change('dueFrom', '2028-02-29');
  const count = list.mock.calls.length;
  await change('dueTo', '2028-02-28');
  expect(root.textContent).toContain('A data inicial');
  expect(list.mock.calls).toHaveLength(count);
  await change('dueTo', '2028-03-01');
  await change('state', 'unavailable');
  expect(root.querySelector<HTMLSelectElement>('[name=mine]')!.disabled).toBe(true);
  await click('Carregar mais');
  expect(list).toHaveBeenLastCalledWith(
    expect.objectContaining({
      state: 'open',
      mine: 'false',
      after: 'cursor',
      dueFrom: '2028-02-29',
      dueTo: '2028-03-01',
      unavailable: 'true',
    }),
  );
  await change('state', 'exams');
  for (const [query] of list.mock.calls.slice(-4)) {
    expect(query).toMatchObject({ dueFrom: '2028-02-29', dueTo: '2028-03-01' });
    expect(query.unavailable).toBeUndefined();
  }
  await change('state', 'open');
  await click('Hoje');
  const current = list.mock.calls.at(-1)![0];
  expect(current.dueFrom).toBeTruthy();
  expect(current.dueFrom).toBe(current.dueTo);
  await click('Todos os prazos');
  expect(list.mock.calls.at(-1)![0].dueFrom).toBeUndefined();
  expect(list.mock.calls.at(-1)![0].dueTo).toBeUndefined();
  root.remove();
});
