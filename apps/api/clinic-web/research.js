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
        await request('research', 'POST', data);
        if (!panel.isConnected) return;
        editor.replaceChildren();
        term.value = state.value = '';
        await load();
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
      next.min = day.value;
      day.addEventListener('change', () => {
        next.min = day.value;
      });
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
      filters.hidden = Boolean(protocolId);
      if (!protocolId) filter();
      footer.replaceChildren();
      if (page.next) footer.append(button('Carregar mais', () => load(protocolId, page.next)));
      report(feedback, '');
    } catch (e) {
      if (current === generation) report(feedback, e.message, true);
    }
  }
  if (canWrite) toolbar.append(button(actions.register, () => edit('register'), true));
  toolbar.append(button('Atualizar protocolos', () => load()));
  await load();
}
