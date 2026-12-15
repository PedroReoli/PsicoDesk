const states = {
  pending: 'Aguardando parecer',
  approved: 'Aprovação registrada',
  rejected: 'Não aprovado',
  suspended: 'Suspenso',
  closed: 'Encerrado',
};
const actions = {
  check: 'Registrar conferência',
  register: 'Cadastrar protocolo',
  amend: 'Registrar emenda',
  approval: 'Registrar parecer favorável',
  rejection: 'Registrar parecer desfavorável',
  suspend: 'Registrar suspensão',
  close: 'Encerrar protocolo',
};
const planFields = [
  ['title', 'Título do protocolo', 'text', 200],
  ['revision', 'Versão do documento', 'text', 80],
  ['investigator', 'Pesquisador responsável', 'text', 160],
  ['institution', 'Instituição responsável', 'text', 200],
  ['purpose', 'Objetivo e escopo', 'textarea', 2000],
  ['dataPlan', 'Dados necessários, acesso, guarda e descarte', 'textarea', 2000],
  [
    'consentPlan',
    'Consentimento, assentimento ou fundamento documentado de dispensa',
    'textarea',
    1500,
  ],
];

export async function researchBoard(
  area,
  { request, canWrite, form, el, field, button, localDate, report, feedback },
) {
  const today = () => localDate(new Date()).slice(0, 10);
  const addDays = (value, days) =>
    new Date(Date.parse(value) + days * 86400000).toISOString().slice(0, 10);
  const date = (d) => d.split('-').reverse().join('/');
  const toolbar = area.querySelector('.toolbar');
  const editor = el('div'),
    items = el('div', undefined, 'items'),
    footer = el('div');
  const notice = el(
    'p',
    'Registre apenas protocolos e decisões já documentadas. Não inclua dados de participantes. Este painel não submete projetos ao CEP nem libera prontuários.',
  );
  const filters = el('section', undefined, 'grid');
  const term = el('input');
  term.type = 'search';
  term.autocomplete = 'off';
  const queryLabel = el('label', 'Título, instituição, responsável ou referência');
  queryLabel.append(term);
  const state = el('select');
  for (const [value, label] of Object.entries({
    '': 'Todas',
    due: 'Conferência pendente',
    ...states,
  }))
    state.add(new Option(label, value));
  const stateLabel = el('label', 'Situação');
  stateLabel.append(state);
  const summary = el('p');
  summary.setAttribute('role', 'status');
  filters.append(queryLabel, stateLabel, summary);
  area.append(notice, editor, filters, items, footer);
  const normalize = (str) =>
    str
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  function filter() {
    let count = 0;
    const needle = normalize(term.value.trim());
    const cards = items.querySelectorAll('article');
    for (const card of cards) {
      const match =
        state.value === 'due'
          ? card.dataset.due === 'true'
          : !state.value || card.dataset.state === state.value;
      card.hidden = !(match && normalize(card.textContent).includes(needle));
      if (!card.hidden) count++;
    }
    summary.textContent = count + ' de ' + cards.length + ' protocolos carregados';
  }
  term.addEventListener('input', filter);
  state.addEventListener('change', filter);
  let generation = 0;
  const agenda = el('section', undefined, 'research-agenda');
  agenda.hidden = true;
  filters.before(agenda);
  const range = el('select');
  for (const [days, label] of [
    [0, 'Até hoje'],
    [7, 'Próximos 7 dias'],
    [30, 'Próximos 30 dias'],
    [90, 'Próximos 90 dias'],
  ])
    range.add(new Option(label, String(days)));
  range.value = '30';
  const rangeLabel = el('label', 'Horizonte da agenda');
  rangeLabel.append(range);
  const metrics = el('div', undefined, 'research-counts');
  metrics.setAttribute('role', 'status');
  const cutoff = el('p');
  const heading = el('h2', 'Conferências internas');
  agenda.append(
    heading,
    rangeLabel,
    cutoff,
    metrics,
    button('Voltar aos protocolos', () => load()),
  );
  const timing = { overdue: 'Em atraso', today: 'Hoje', upcoming: 'Próximas' };
  function fail(error) {
    if ([401, 403].includes(error.status)) {
      generation++;
      area.replaceChildren(el('p', 'Acesso à pesquisa encerrado. Abra o módulo novamente.'));
      return;
    }
    report(feedback, error.message, true);
  }
  function reviewCard(row) {
    const entry = el('article', undefined, 'card item research-review');
    entry.dataset.timing = row.timing;
    const actionsBar = el('div', undefined, 'actions');
    actionsBar.append(button('Histórico', () => load(row.protocolId)));
    if (canWrite)
      actionsBar.append(
        button(actions.check, async () => {
          const current = ++generation;
          try {
            const page = await request(
              'research?' + new URLSearchParams({ protocolId: row.protocolId }),
            );
            if (current !== generation || !area.isConnected) return;
            const latest = page.items[0];
            if (latest?.id !== row.id || latest.status !== 'approved') {
              await reviews();
              report(feedback, 'O protocolo mudou. Confira a agenda atualizada.', true);
              return;
            }
            edit('check', latest);
          } catch (error) {
            if (current === generation) fail(error);
          }
        }),
      );
    entry.append(
      el('strong', timing[row.timing] + ' · ' + date(row.reviewOn)),
      el('h3', row.title + ' · ' + row.revision),
      el('p', row.investigator),
      actionsBar,
    );
    return entry;
  }
  async function reviews(after, asOf = today()) {
    const current = ++generation;
    const through = addDays(asOf, Number(range.value));
    const query = new URLSearchParams({ asOf, through });
    if (after) query.set('after', after);
    if (!after) {
      agenda.hidden = false;
      filters.hidden = true;
      items.replaceChildren();
      metrics.replaceChildren();
      footer.replaceChildren();
      cutoff.textContent =
        'Até ' +
        date(through) +
        ', incluindo atrasos. Estas datas são internas e não indicam validade do parecer.';
    }
    report(feedback, 'Consultando conferências…');
    try {
      const page = await request('research/reviews?' + query);
      if (current !== generation || !area.isConnected) return;
      metrics.replaceChildren(
        ...Object.entries(timing).map(([key, label]) => {
          const tile = el('div');
          tile.dataset.timing = key;
          tile.append(el('strong', String(page.totals[key])), el('span', label));
          return tile;
        }),
      );
      for (const row of page.items) items.append(reviewCard(row));
      if (!items.childElementCount)
        items.append(el('p', 'Nenhuma conferência prevista até esta data.'));
      footer.replaceChildren();
      if (page.next)
        footer.append(button('Carregar mais conferências', () => reviews(page.next, asOf)));
      report(feedback, '');
    } catch (error) {
      if (current === generation) fail(error);
    }
  }
  range.addEventListener('change', () => reviews());
  function edit(action, row) {
    if (editor.childElementCount) {
      report(feedback, 'Salve ou feche o formulário atual antes de iniciar outro registro.', true);
      return;
    }
    const panel = el('section', undefined, 'card stack');
    panel.append(
      el('h2', actions[action]),
      button('Voltar sem salvar', () => editor.replaceChildren()),
    );
    if (row) panel.append(el('strong', row.plan.title + ' · ' + row.plan.revision));
    const specs = [['occurredOn', 'Data do evento', 'date']];
    if (['register', 'amend'].includes(action)) specs.push(...planFields);
    if (['approval', 'rejection'].includes(action))
      specs.push(
        ['committee', 'Comitê de ética', 'text', 200],
        ['reference', 'Identificação do parecer', 'text', 200],
      );
    if (['approval', 'check'].includes(action))
      specs.push(['reviewOn', 'Próxima conferência interna', 'date']);
    if (action === 'close')
      specs.push(['reference', 'Referência do relatório final ou arquivamento', 'text', 200]);
    if (action === 'check')
      specs.push(['reason', 'Resultado da conferência e providências', 'textarea', 1500]);
    if (['close', 'suspend', 'amend', 'rejection'].includes(action))
      specs.push(['reason', 'Justificativa documentada', 'textarea', 1500]);
    const requestId = crypto.randomUUID();
    const node = form(
      panel,
      specs.map(([key, label, type]) => field(key, label, type)),
      { ...row?.plan, revision: '', occurredOn: today() },
      'Salvar registro',
      async (values) => {
        const data = { action, requestId, ...values };
        if (row) data.previousId = row.id;
        if (['register', 'amend'].includes(action)) {
          data.plan = {};
          for (const [key] of planFields) {
            data.plan[key] = values[key];
            delete data[key];
          }
        }
        try {
          await request('research', 'POST', data);
        } catch (error) {
          if ([401, 403].includes(error.status)) {
            fail(error);
            return;
          }
          throw error;
        }
        if (!panel.isConnected) return;
        editor.replaceChildren();
        term.value = state.value = '';
        if (agenda.hidden) await load();
        else await reviews();
      },
    );
    for (const [key, , type, max] of specs) {
      const input = node.elements.namedItem(key);
      if (type === 'date') continue;
      input.minLength = 2;
      input.maxLength = max;
    }
    const day = node.elements.namedItem('occurredOn');
    day.max = today();
    if (row) day.min = row.event.occurredOn;
    if (['approval', 'check'].includes(action)) {
      const next = node.elements.namedItem('reviewOn');
      const updateMin = () => {
        next.min = day.value && action === 'check' ? addDays(day.value, 1) : day.value;
      };
      updateMin();
      day.addEventListener('change', updateMin);
    }
    editor.replaceChildren(panel);
    day.focus();
  }
  function card(row, history) {
    const { plan, status, event, opinion } = row;
    const article = el('article', undefined, 'card item');
    article.dataset.state = status;
    article.dataset.due = String(status === 'approved' && opinion?.reviewOn <= today());
    article.append(
      el('h2', plan.title + ' · ' + plan.revision),
      el('strong', states[status]),
      el('p', plan.investigator + ' · ' + plan.institution),
      el(
        'p',
        'Evento ' +
          row.version +
          ' · ' +
          actions[event.action] +
          ' · ' +
          date(event.occurredOn) +
          ' · ' +
          row.author,
      ),
    );
    if (opinion)
      article.append(
        el('p', opinion.committee + ' · ' + opinion.reference + ' · ' + date(opinion.decidedOn)),
      );
    if (status === 'approved' && opinion?.reviewOn)
      article.append(
        el(
          'strong',
          (!history && opinion.reviewOn <= today()
            ? 'Conferência pendente desde '
            : 'Conferência prevista para ') + date(opinion.reviewOn),
        ),
      );
    if (event.reason) article.append(el('p', event.reason));
    if (event.action === 'close') article.append(el('p', 'Encerramento · ' + event.reference));
    const detail = el('details');
    detail.append(
      el('summary', 'Detalhes e referência de auditoria'),
      el('p', 'Protocolo · ' + row.protocolId),
      el('p', 'Registrado em ' + new Date(row.createdAt).toLocaleString('pt-BR')),
    );
    for (const [key, label] of planFields.slice(4))
      detail.append(el('strong', label), el('p', plan[key]));
    article.append(detail);
    if (!history) {
      const bar = el('div', undefined, 'actions');
      bar.append(button('Histórico', () => load(row.protocolId)));
      if (canWrite && status !== 'closed') {
        const options =
          status === 'approved'
            ? ['check', 'amend', 'suspend']
            : status === 'rejected'
              ? ['amend']
              : ['approval', 'rejection', 'amend'];
        for (const key of [...options, 'close'])
          bar.append(button(actions[key], () => edit(key, row)));
      }
      article.append(bar);
    }
    return article;
  }
  async function load(protocolId, before) {
    const current = ++generation;
    const query = new URLSearchParams();
    if (protocolId) query.set('protocolId', protocolId);
    if (before) query.set('before', before);
    report(feedback, 'Consultando protocolos…');
    try {
      const page = await request('research' + (query.size ? '?' + query : ''));
      if (current !== generation || !area.isConnected) return;
      if (!before) {
        items.replaceChildren();
        if (protocolId)
          items.append(
            el('h2', 'Histórico do protocolo'),
            button('Voltar aos protocolos', () => load()),
          );
        if (!page.items.length) items.append(el('p', 'Nenhum protocolo encontrado.'));
      }
      for (const row of page.items) items.append(card(row, Boolean(protocolId)));
      agenda.hidden = true;
      filters.hidden = Boolean(protocolId);
      if (!protocolId) filter();
      footer.replaceChildren();
      if (page.next) footer.append(button('Carregar mais', () => load(protocolId, page.next)));
      report(feedback, '');
    } catch (e) {
      if (current === generation) fail(e);
    }
  }
  if (canWrite) toolbar.append(button(actions.register, () => edit('register'), true));
  toolbar.append(button('Agenda de conferências', () => reviews()));
  toolbar.append(button('Atualizar protocolos', () => load()));
  await load();
}
