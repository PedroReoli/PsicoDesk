const ongoingOutcomes = {
  progressing: 'Em progresso',
  stable: 'Sem mudança',
  regressed: 'Regressão',
};
const finalOutcomes = {
  achieved: 'Atingida',
  partial: 'Parcialmente atingida',
  unmet: 'Não atingida',
};
const goalFields = {
  priority: 'Prioridade da pessoa',
  indicator: 'Indicador e forma de acompanhamento',
  baseline: 'Ponto de partida',
  target: 'Resultado esperado',
  actions: 'Ações e responsabilidades combinadas',
};
const kinds = {
  goal: 'Meta terapêutica',
  referral: 'Encaminhamento e contrarreferência',
  exam: 'Exame e resultado',
  return: 'Retorno',
  review: 'Reavaliação do plano',
  feedback: 'Devolutiva',
  other: 'Outro acompanhamento',
};
const panels = { goals: 'goal', referrals: 'referral', exams: 'exam' };
const reasons = {
  unanswered: 'Sem resposta',
  invalid: 'Contato desatualizado',
  unconfirmed: 'Identidade não confirmada',
  other: 'Outro impedimento',
};
const actions = {
  attempt: 'Tentativa sem comunicação',
  assess: 'Meta reavaliada',
  create: 'Criada',
  accept: 'Aceite registrado',
  receive: 'Resultado recebido',
  correct: 'Laudo retificado',
  review: 'Revisão registrada',
  update: 'Atualizada',
  done: 'Concluída',
  cancelled: 'Cancelada',
};
function element(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function localDay(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
const dateLabel = (value) => value.split('-').reverse().join('/');
function control(parent, key, title, type, options = {}, value = '') {
  const label = element('label', title);
  const input = element(type === 'date' ? 'input' : type);
  if (type === 'date') input.type = 'date';
  if (type === 'select')
    for (const [id, name] of Object.entries(options)) input.add(new Option(name, id));
  if (type === 'textarea') {
    input.rows = 4;
    input.maxLength = 2000;
    input.minLength = 2;
  }
  input.name = key;
  input.required = true;
  input.value = value;
  label.append(input);
  parent.append(label);
  return input;
}
function goalTimeline(versions) {
  const first = versions.find((row) => row.action === 'create');
  if (!first?.goal) return;
  const area = element('div', undefined, 'hl-goal-history');
  area.tabIndex = 0;
  area.setAttribute('role', 'region');
  area.setAttribute('aria-label', 'Evolução da meta');
  const table = element('table');
  table.createCaption().textContent = 'Evolução da meta · ' + first.goal.indicator;
  const head = table.createTHead().insertRow();
  for (const title of [
    'Data',
    'Resultado observado',
    'Avaliação',
    'Profissional',
    'Próximos passos',
  ]) {
    const cell = element('th', title);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = table.createTBody();
  function append(day, observed, outcome, author, plan) {
    const tr = body.insertRow();
    const date = element('th', dateLabel(day));
    date.scope = 'row';
    tr.append(date);
    for (const value of [observed, outcome, author, plan]) tr.insertCell().textContent = value;
  }
  append(
    first.goal.agreedOn,
    first.goal.baseline,
    'Ponto de partida',
    first.author,
    first.goal.actions,
  );
  for (const row of versions) {
    if (!['assess', 'done'].includes(row.action)) continue;
    const a = row.assessment;
    append(
      a.assessedOn,
      a.observed,
      ongoingOutcomes[a.outcome] ?? finalOutcomes[a.outcome],
      row.reviewer,
      row.nextSteps,
    );
  }
  area.append(table);
  return area;
}
function showDetails(parent, row) {
  if (row.goal) {
    parent.append(element('p', 'Pactuada em ' + dateLabel(row.goal.agreedOn)));
    for (const [key, label] of Object.entries(goalFields))
      parent.append(element('p', label + ' · ' + row.goal[key]));
    if (row.assessment) {
      const a = row.assessment;
      const outcome = ongoingOutcomes[a.outcome] ?? finalOutcomes[a.outcome];
      parent.append(
        element('strong', outcome + ' · avaliação ' + row.reviewCount),
        element('p', dateLabel(a.assessedOn) + ' · ' + row.reviewer),
        element('p', 'Observado · ' + a.observed),
        element('p', 'Continuidade · ' + row.nextSteps),
      );
    } else if (row.state === 'open') parent.append(element('strong', 'Sem avaliação registrada'));
    return;
  }
  if (row.exam) {
    const { requestedOn, result, review, communication } = row.exam;
    parent.append(element('p', 'Solicitação · ' + dateLabel(requestedOn)));
    if (result)
      parent.append(
        element(
          'p',
          'Recebimento · ' +
            dateLabel(result.receivedOn) +
            ' · ' +
            result.source +
            ' · ' +
            result.reference,
        ),
      );
    if (review)
      parent.append(
        element(
          'p',
          'Revisão · ' +
            dateLabel(review.reviewedOn) +
            ' · ' +
            review.reviewer +
            '\n' +
            review.plan,
        ),
      );
    const a = row.exam.attempt;
    if (a) {
      parent.append(
        element('strong', 'Tentativas sem comunicação · ' + row.exam.attemptCount),
        element(
          'p',
          'Última tentativa · ' +
            dateLabel(a.attemptedOn) +
            ' · ' +
            row.exam.attemptedBy +
            ' · ' +
            a.channel +
            ' · ' +
            reasons[a.reason],
        ),
      );
      if (a.escalatedTo) parent.append(element('p', 'Acionado nesta tentativa · ' + a.escalatedTo));
      if (row.state === 'open')
        parent.append(
          element('p', 'Novo contato em ' + dateLabel(a.nextOn) + ' · ' + row.exam.nextStep),
        );
    }
    if (communication)
      parent.append(
        element(
          'p',
          'Comunicação · ' +
            dateLabel(communication.communicatedOn) +
            ' · ' +
            communication.recipient +
            ' · ' +
            communication.channel,
        ),
      );
    if (row.state === 'open')
      parent.append(
        element(
          'strong',
          !result
            ? 'Aguardando resultado'
            : !review
              ? 'Aguardando revisão'
              : 'Comunicação pendente',
        ),
      );
    return;
  }

  if (!row.destination) return;
  parent.append(element('p', 'Destino · ' + row.destination));
  if (row.state === 'open')
    parent.append(
      element(
        'strong',
        row.accepted ? 'Acompanhamento assumido' : 'Aguardando aceite do responsável',
      ),
    );
  if (row.reply)
    parent.append(
      element(
        'p',
        'Contrarreferência · ' + row.reply.source + ' · ' + dateLabel(row.reply.receivedOn),
      ),
      element('p', 'Continuidade · ' + row.reply.continuity),
    );
}
export function followUpBoard(
  root,
  { patientId, patientName, userId, canWrite, list, team, save, openPatient },
) {
  root.classList.add('hl-follow');
  const header = element('div', undefined, 'hl-follow-bar');
  const filters = element('div', undefined, 'hl-follow-filters');
  const notice = element('p');
  notice.setAttribute('role', 'status');
  const editor = element('section');
  const cards = element('section');
  const state = control(
    filters,
    'state',
    'Situação',
    'select',
    {
      open: 'Em aberto',
      unavailable: 'Abertas com responsável sem acesso',
      closed: 'Encerradas',
      referrals: 'Painel de encaminhamentos',
      exams: 'Painel de exames',
      goals: 'Painel de metas',
    },
    'open',
  );
  const mine = control(
    filters,
    'mine',
    'Responsável',
    'select',
    { false: 'Equipe vinculada', true: 'Minhas pendências' },
    'false',
  );
  const from = control(filters, 'dueFrom', 'Vencimento a partir de', 'date');
  const to = control(filters, 'dueTo', 'Vencimento até', 'date');
  from.required = to.required = false;
  const presets = element('div', undefined, 'hl-follow-bar');
  presets.setAttribute('role', 'group');
  presets.setAttribute('aria-label', 'Atalhos de vencimento');
  for (const [label, start, end] of [
    ['Até ontem', null, -1],
    ['Hoje', 0, 0],
    ['Próximos 7 dias', 1, 7],
    ['Todos os prazos', null, null],
  ]) {
    presets.append(
      button(label, () => {
        from.value = start === null ? '' : localDay(start);
        to.value = end === null ? '' : localDay(end);
        return load();
      }),
    );
  }
  function range() {
    return {
      ...(from.value ? { dueFrom: from.value } : {}),
      ...(to.value ? { dueTo: to.value } : {}),
    };
  }
  root.replaceChildren(
    element(
      'h2',
      patientId ? 'Acompanhamento de ' + patientName : 'Pendências dos pacientes vinculados',
    ),
    element(
      'p',
      'O período usa o prazo da versão atual, inclusive nas encerradas. Datas pelo calendário deste dispositivo. Não há alertas automáticos.',
    ),
    header,
    filters,
    presets,
    notice,
    editor,
    cards,
  );
  let busy = false;
  async function run(work) {
    if (busy) return;
    busy = true;
    root.setAttribute('aria-busy', 'true');
    state.disabled = mine.disabled = from.disabled = to.disabled = true;
    for (const choice of presets.children) choice.disabled = true;
    notice.textContent = '';
    try {
      await work();
    } catch (error) {
      if (
        error.status === 401 ||
        error.status === 403 ||
        error.code === 'FORBIDDEN' ||
        error.code === 'INVALID_SESSION'
      ) {
        toggle(false);
        cards.replaceChildren();
      }
      notice.textContent = error.message || 'Não foi possível carregar as pendências.';
    } finally {
      state.disabled = from.disabled = to.disabled = false;
      mine.disabled = state.value === 'unavailable';
      for (const choice of presets.children) choice.disabled = false;
      busy = false;
      root.removeAttribute('aria-busy');
    }
  }
  function button(text, work) {
    const node = element('button', text);
    node.type = 'button';
    node.addEventListener('click', () => run(work));
    return node;
  }
  function toggle(editing) {
    cards.hidden = filters.hidden = presets.hidden = header.hidden = editing;
    editor.replaceChildren();
  }
  async function edit(action, row) {
    const id = row?.patientId ?? patientId;
    const members = ['create', 'update'].includes(action) ? await team(id) : [];
    const form = element('form');
    form.append(
      element(
        'h3',
        {
          create: 'Nova pendência',
          assess: 'Reavaliar meta',
          accept: 'Assumir acompanhamento',
          receive: 'Registrar recebimento',
          correct: 'Registrar laudo retificado',
          review: 'Registrar revisão',
          attempt: 'Registrar tentativa sem comunicação',
          update: 'Atualizar acompanhamento',
          done: row?.goal
            ? 'Encerrar meta'
            : row?.exam
              ? 'Registrar comunicação'
              : 'Concluir pendência',
          cancelled: 'Cancelar pendência',
        }[action],
      ),
    );
    form.append(
      element('strong', row?.patient ?? patientName),
      element(
        'p',
        row?.description ?? 'Registre somente as informações necessárias à equipe vinculada.',
      ),
    );
    if (action === 'create') {
      const kind = control(form, 'kind', 'Tipo', 'select', kinds, panels[state.value] ?? 'return');
      const destination = control(
        form,
        'destination',
        'Serviço ou profissional de destino',
        'input',
      );
      destination.minLength = 2;
      destination.maxLength = 200;
      const requested = control(form, 'requestedOn', 'Data da solicitação', 'date', {}, localDay());
      requested.max = localDay();
      const description = control(form, 'description', 'Objetivo ou ação combinada', 'textarea');
      const goalSection = element('section');
      const agreed = control(goalSection, 'agreedOn', 'Data de pactuação', 'date', {}, localDay());
      agreed.max = localDay();
      for (const [name, title] of Object.entries(goalFields)) {
        const input = control(goalSection, name, title, 'textarea');
        if (name !== 'actions') {
          input.maxLength = 500;
          input.rows = 2;
        }
      }
      form.append(goalSection);
      const hint = element(
        'p',
        'O responsável acompanha o retorno. O sistema não envia dados ao destino.',
      );
      form.append(hint);
      const toggleType = () => {
        const referral = kind.value === 'referral';
        const isGoal = kind.value === 'goal';
        goalSection.hidden = !isGoal;
        for (const field of goalSection.querySelectorAll('input,textarea'))
          field.disabled = !isGoal;
        const due = form.elements.namedItem('dueDate');
        if (due) {
          due.min = isGoal ? agreed.value : '';
          due.parentElement.firstChild.textContent = isGoal ? 'Prazo para reavaliação' : 'Prazo';
        }
        requested.disabled = requested.parentElement.hidden = kind.value !== 'exam';
        hint.hidden = destination.disabled = destination.parentElement.hidden = !referral;
        description.parentElement.firstChild.textContent = isGoal
          ? 'Objetivo pactuado'
          : referral
            ? 'Motivo e questão para o serviço de destino'
            : kind.value === 'exam'
              ? 'Exame solicitado e finalidade'
              : 'Objetivo ou ação combinada';
      };
      agreed.onchange = kind.onchange = toggleType;
      toggleType();
    } else {
      showDetails(form, row);
      if (row.exam) {
        const date = (name, title, min) => {
          const d = control(form, name, title, 'date', {}, localDay());
          d.min = min;
          d.max = localDay();
        };
        const text = (name, title, max) => {
          const field = control(form, name, title, 'input');
          field.minLength = 2;
          field.maxLength = max;
        };
        if (action === 'receive' || action === 'correct') {
          if (action === 'correct')
            form.append(
              element(
                'strong',
                'O laudo anterior e a revisão ficarão no histórico. O novo resultado precisa de nova revisão.',
              ),
            );
          date(
            'receivedOn',
            'Data de recebimento',
            row.exam.attempt?.attemptedOn ??
              row.exam.review?.reviewedOn ??
              row.exam.result?.receivedOn ??
              row.exam.requestedOn,
          );
          text('source', 'Laboratório ou serviço de origem', 200);
          text('reference', 'Referência do laudo ou documento', 300);
        }
        if (action === 'attempt') {
          form.append(
            element(
              'p',
              'A tentativa mantém o prazo e o responsável. Não há envio de mensagens. Use o protocolo da clínica para acionar a equipe.',
            ),
          );
          date(
            'attemptedOn',
            'Data da tentativa',
            row.exam.attempt?.attemptedOn ?? row.exam.review.reviewedOn,
          );
          text('channel', 'Canal utilizado, sem telefone ou endereço', 120);
          control(form, 'reason', 'Impedimento', 'select', { '': 'Selecione', ...reasons });
          const escalation = control(
            form,
            'escalatedTo',
            'Profissional ou equipe já acionada (opcional)',
            'input',
          );
          escalation.required = false;
          escalation.minLength = 2;
          escalation.maxLength = 200;
          const next = control(form, 'nextOn', 'Data para novo contato', 'date');
          const attempted = form.elements.namedItem('attemptedOn');
          next.min = attempted.value;
          attempted.addEventListener('change', () => {
            next.min = attempted.value;
          });
        }
        if (action === 'review') date('reviewedOn', 'Data da revisão', row.exam.result.receivedOn);
        if (action === 'done') {
          date(
            'communicatedOn',
            'Data da comunicação',
            row.exam.attempt?.attemptedOn ?? row.exam.review.reviewedOn,
          );
          text('recipient', 'Pessoa que recebeu as orientações', 200);
          text('channel', 'Canal utilizado', 120);
        }
      }
      if (action === 'accept')
        form.append(
          element(
            'p',
            'O aceite confirma a responsabilidade pelo acompanhamento interno. O atendimento no destino deve ser conferido separadamente.',
          ),
        );
      if (action === 'done' && row.destination) {
        const source = control(form, 'source', 'Serviço ou profissional que respondeu', 'input');
        source.minLength = 2;
        source.maxLength = 200;
        const received = control(
          form,
          'receivedOn',
          'Data de recebimento da resposta',
          'date',
          {},
          localDay(),
        );
        received.max = localDay();
      }
      if (row.goal && (action === 'assess' || action === 'done')) {
        const day = control(form, 'assessedOn', 'Data da avaliação', 'date', {}, localDay());
        day.min = row.assessment?.assessedOn ?? row.goal.agreedOn;
        day.max = localDay();
        control(form, 'observed', 'Resultado observado no indicador', 'textarea').maxLength = 1000;
        control(form, 'outcome', 'Avaliação profissional', 'select', {
          '': 'Selecione',
          ...(action === 'done' ? finalOutcomes : ongoingOutcomes),
        });
        if (action === 'assess') {
          const next = control(form, 'dueDate', 'Próxima reavaliação', 'date');
          next.min = day.value;
          day.onchange = () => {
            next.min = day.value;
          };
        }
      }
      const labels = {
        correct: 'Motivo da retificação e conferência do novo laudo',
        receive: 'Conferência e observações de recebimento',
        review: 'Avaliação, conduta e próximos passos',
        attempt: 'Próxima ação e providências já tomadas',
        assess: 'Ajustes e próximos passos combinados',
        accept: 'Próximo passo combinado',
        done: row.goal
          ? 'Síntese do encerramento e continuidade'
          : row.exam
            ? 'Orientações comunicadas e seguimento combinado'
            : row.destination
              ? 'Síntese da resposta e comunicação à equipe'
              : 'Resultado e comunicação à equipe',
        cancelled: 'Justificativa do cancelamento',
        update: 'Andamento e motivo da alteração',
      };
      control(form, 'progress', labels[action], 'textarea');
    }
    if (action === 'done' && row.destination)
      control(form, 'continuity', 'Plano de continuidade e responsável', 'textarea');
    if (action === 'create' || action === 'update') {
      const options = Object.fromEntries(
        members.map((person) => [
          person.id,
          [person.name, person.discipline, person.registration].filter(Boolean).join(' · '),
        ]),
      );
      const selected = row ? row.assigneeId : userId;
      control(
        form,
        'assigneeId',
        'Responsável vinculado',
        'select',
        { '': 'Selecione', ...options },
        Object.hasOwn(options, selected) ? selected : '',
      );
      const due = control(form, 'dueDate', 'Prazo', 'date', {}, row?.dueDate ?? localDay());
      if (row?.goal) due.min = row.assessment?.assessedOn ?? row.goal.agreedOn;
      if (action === 'create') form.elements.namedItem('kind').dispatchEvent(new Event('change'));
    }
    const bar = element('div', undefined, 'hl-follow-bar');
    const submit = element('button', 'Salvar');
    submit.type = 'submit';
    bar.append(
      submit,
      button('Voltar sem salvar', () => {
        toggle(false);
        return load();
      }),
    );
    form.append(bar);
    const requestId = crypto.randomUUID();
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void run(async () => {
        const values = Object.fromEntries(new FormData(form));
        function group(key, names) {
          values[key] = {};
          for (const name of names) {
            values[key][name] = values[name];
            delete values[name];
          }
        }
        if (values.kind === 'goal') group('goal', ['agreedOn', ...Object.keys(goalFields)]);
        if (row?.goal && (action === 'assess' || action === 'done'))
          group('assessment', ['assessedOn', 'observed', 'outcome']);
        if (action === 'receive' || action === 'correct')
          group('result', ['source', 'receivedOn', 'reference']);
        if (action === 'attempt') {
          group('attempt', ['attemptedOn', 'channel', 'reason', 'escalatedTo', 'nextOn']);
          if (!values.attempt.escalatedTo.trim()) delete values.attempt.escalatedTo;
        }
        if (action === 'done' && row.exam)
          group('communication', ['communicatedOn', 'recipient', 'channel']);
        if (action === 'done' && row.destination) {
          const { source, receivedOn, continuity } = values;
          values.reply = { source, receivedOn, continuity };
          delete values.source;
          delete values.receivedOn;
          delete values.continuity;
        }
        await save(id, { action, requestId, ...(row ? { previousId: row.id } : {}), ...values });
        toggle(false);
        if (!panels[state.value] || (action === 'create' && panels[state.value] !== values.kind)) {
          state.value = action === 'done' || action === 'cancelled' ? 'closed' : 'open';
          mine.value = 'false';
        }
        await load();
      });
    });
    toggle(true);
    editor.append(form);
    form.querySelector('select,input:not(:disabled),textarea').focus();
  }
  async function history(row) {
    const all = [];
    let after;
    do {
      const page = await list({ patientId: row.patientId, taskId: row.taskId, after });
      if (!root.isConnected) return;
      all.push(...page.items);
      after = page.next;
    } while (after);
    toggle(true);
    editor.append(
      button('Voltar à lista', () => {
        toggle(false);
        return load();
      }),
      element('h3', row.patient + ' · ' + row.description),
    );
    all.sort((a, b) => a.version - b.version);
    if (row.goal) {
      const timeline = goalTimeline(all);
      if (timeline) editor.append(timeline, element('h3', 'Histórico de alterações'));
    }
    for (const item of all.reverse()) {
      const entry = element('article');
      entry.append(
        element('strong', actions[item.action] + ' · versão ' + item.version),
        element('small', new Date(item.createdAt).toLocaleString('pt-BR') + ' · ' + item.author),
        element('p', item.assignee + ' · prazo ' + dateLabel(item.dueDate)),
      );
      if (!item.goal || item.action === 'create') showDetails(entry, item);
      if (item.progress && item.action !== 'review') entry.append(element('p', item.progress));
      editor.append(entry);
    }
  }
  async function taskPanel(kind) {
    const tasks = new Map();
    for (const status of ['open', 'closed']) {
      let after;
      const seen = new Set();
      do {
        const page = await list({ patientId, state: status, mine: mine.value, after, ...range() });
        if (!root.isConnected) return;
        for (const item of page.items) {
          if (item.kind !== kind) continue;
          if ((tasks.get(item.taskId)?.version ?? 0) < item.version) tasks.set(item.taskId, item);
        }
        after = page.next;
        if (after && seen.has(after)) throw new Error('A fila mudou. Atualize a lista.');
        seen.add(after);
      } while (after);
    }
    const rows = [...tasks.values()];
    const today = localDay();
    const groups =
      kind === 'goal'
        ? [
            ['Em aberto', (r) => r.state === 'open'],
            ['Sem avaliação', (r) => r.state === 'open' && !r.assessment],
            ['Revisão atrasada', (r) => r.state === 'open' && r.dueDate < today],
            ...Object.entries({ ...ongoingOutcomes, ...finalOutcomes }).map(([key, label]) => [
              label,
              (r) => r.state !== 'cancelled' && r.assessment?.outcome === key,
            ]),
            ['Canceladas', (r) => r.state === 'cancelled'],
          ]
        : kind === 'exam'
          ? [
              ['Em aberto', (r) => r.state === 'open'],
              ['Aguardando resultado', (r) => r.state === 'open' && r.exam && !r.exam.result],
              ['Aguardando revisão', (r) => r.state === 'open' && r.exam?.result && !r.exam.review],
              ['Comunicação pendente', (r) => r.state === 'open' && r.exam?.review],
              [
                'Contato previsto até hoje',
                (r) => r.state === 'open' && r.exam?.attempt?.nextOn <= today,
              ],
              [
                'Última tentativa com equipe acionada',
                (r) => r.state === 'open' && r.exam?.attempt?.escalatedTo,
              ],
              ['Em atraso', (r) => r.state === 'open' && r.dueDate < today],
              ['Comunicados', (r) => r.state === 'done' && r.exam?.communication],
              ['Cancelados', (r) => r.state === 'cancelled'],
              ['Formato anterior', (r) => !r.exam],
            ]
          : [
              ['Em aberto', (r) => r.state === 'open'],
              ['Sem aceite', (r) => r.state === 'open' && r.destination && !r.accepted],
              ['Aguardando resposta', (r) => r.state === 'open' && r.accepted],
              ['Em atraso', (r) => r.state === 'open' && r.dueDate < today],
              ['Com contrarreferência', (r) => r.state === 'done' && r.reply],
              ['Cancelados', (r) => r.state === 'cancelled'],
              ['Formato anterior', (r) => !r.destination],
            ];
    const panel = element('section');
    const bar = element('div', undefined, 'hl-follow-bar');
    const results = element('section');
    function show(label, items) {
      for (const item of bar.children)
        item.setAttribute('aria-pressed', String(item.dataset.group === label));
      results.replaceChildren(element('h3', label + ' · ' + items.length));
      if (!items.length) results.append(element('p', 'Nenhum registro neste grupo.'));
      renderRows(results, items);
    }
    for (const [label, test] of groups) {
      const items = rows.filter(test);
      const choice = button(label + ' · ' + items.length, () => show(label, items));
      choice.dataset.group = label;
      bar.append(choice);
    }
    panel.append(
      element(
        'h3',
        (kind === 'goal' ? 'Metas · ' : kind === 'exam' ? 'Exames · ' : 'Encaminhamentos · ') +
          rows.length,
      ),
      element(
        'p',
        'Cada registro aparece uma vez no total. Os grupos podem se sobrepor. Atualize a lista após mudanças na equipe.',
      ),
      bar,
      results,
    );
    cards.append(panel);
    show('Em aberto', rows.filter(groups[0][1]));
  }
  async function load(after) {
    if (!after) cards.replaceChildren();
    const unavailable = state.value === 'unavailable';
    if (unavailable) mine.value = 'false';
    if (
      from.validity.badInput ||
      to.validity.badInput ||
      (from.value && to.value && from.value > to.value)
    ) {
      notice.textContent =
        'Confira os vencimentos. A data inicial deve ser anterior ou igual à final.';
      return;
    }
    if (panels[state.value]) return taskPanel(panels[state.value]);
    const page = await list({
      patientId,
      state: unavailable ? 'open' : state.value,
      mine: mine.value,
      after,
      ...range(),
      ...(unavailable ? { unavailable: 'true' } : {}),
    });
    cards.querySelector('.hl-next')?.remove();
    if (!page.items.length && !after)
      cards.append(element('p', 'Nenhuma pendência para estes filtros.'));
    renderRows(cards, page.items);
    if (page.next) {
      const more = button('Carregar mais', () => load(page.next));
      more.className = 'hl-next';
      cards.append(more);
    }
  }
  function renderRows(target, items) {
    const today = localDay();
    for (const row of items) {
      const card = element('article');
      const open = row.state === 'open';
      const late = open && row.dueDate < today;
      const badge = open
        ? late
          ? 'Em atraso'
          : row.dueDate === today
            ? 'Vence hoje'
            : 'Em aberto'
        : actions[row.state];
      const title = element('div', undefined, 'hl-follow-bar');
      title.append(
        element('strong', kinds[row.kind]),
        element('span', badge + ' · ' + dateLabel(row.dueDate), late ? 'hl-late' : 'hl-due'),
      );
      card.append(
        title,
        element('h3', row.patient + ' · ' + row.patientId.slice(0, 8)),
        element('p', row.description),
        element('p', 'Responsável · ' + row.assignee),
      );
      showDetails(card, row);
      if (open && !row.available)
        card.append(element('strong', 'Responsável sem acesso. Reatribua a pendência.', 'hl-late'));
      if (
        row.progress &&
        !['review', 'attempt'].includes(row.action) &&
        !(row.goal && ['assess', 'done'].includes(row.action))
      )
        card.append(element('p', row.progress));
      const bar = element('div', undefined, 'hl-follow-bar');
      bar.append(button('Histórico', () => history(row)));
      if (!patientId) bar.append(button('Abrir prontuário', () => openPatient(row.patientId)));
      if (canWrite && open) {
        if (row.assigneeId === userId) {
          if (row.goal) {
            bar.append(
              button('Reavaliar meta', () => edit('assess', row)),
              button('Encerrar meta', () => edit('done', row)),
            );
          } else if (row.exam) {
            const [label, action] = !row.exam.result
              ? ['Registrar recebimento', 'receive']
              : !row.exam.review
                ? ['Registrar revisão', 'review']
                : ['Registrar comunicação', 'done'];
            bar.append(button(label, () => edit(action, row)));
            if (row.exam.review)
              bar.append(button('Registrar tentativa sem comunicação', () => edit('attempt', row)));
            if (row.exam.result)
              bar.append(button('Registrar laudo retificado', () => edit('correct', row)));
          } else if (row.destination && !row.accepted)
            bar.append(button('Assumir acompanhamento', () => edit('accept', row)));
          else
            bar.append(
              button(row.destination ? 'Registrar contrarreferência' : 'Concluir', () =>
                edit('done', row),
              ),
            );
        }
        bar.append(
          button('Atualizar ou reatribuir', () => edit('update', row)),
          button('Cancelar pendência', () => edit('cancelled', row)),
        );
      }
      card.append(bar);
      target.append(card);
    }
  }
  if (patientId && canWrite) header.append(button('Nova pendência', () => edit('create')));
  header.append(button('Atualizar lista', () => load()));
  filters.addEventListener('change', () => run(() => load()));
  void run(() => load());
}
