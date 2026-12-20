const ownerGroups = {
  Privacidade: [
    'privacy',
    'policy',
    'notice',
    'retention',
    'sharing',
    'guardian',
    'incident',
    'sessions',
  ],
  Recepção: ['arrival', 'wait', 'booking', 'shift', 'leave'],
  Financeiro: ['cashflow', 'receivables', 'expense', 'commission', 'package'],
  Estrutura: ['unit', 'contract', 'room', 'service', 'insurance', 'supplier', 'stock'],
};
const labels = {
  notice: 'Leituras do aviso',
  retention: 'Retenção',
  sharing: 'Compartilhamentos',
  guardian: 'Responsáveis legais',
  contract: 'Contratos',
  shift: 'Expediente',
  privacy: 'Pedidos de dados',
  policy: 'Aviso de privacidade',
  incident: 'Incidentes',
  sessions: 'Sessões ativas',
  arrival: 'Check-in',
  wait: 'Lista de espera',
  booking: 'Reserva de sala',
  leave: 'Afastamentos',
  cashflow: 'Fluxo de caixa',
  receivables: 'Contas a receber',
  expense: 'Despesas',
  commission: 'Repasses',
  package: 'Pacotes',
  unit: 'Unidades',
  room: 'Salas',
  service: 'Serviços',
  insurance: 'Convênios',
  supplier: 'Fornecedores',
  stock: 'Estoque',
};
const fields = {
  retention: ['responsible', 'due'],
  sharing: ['patientId', 'responsible', 'due'],
  guardian: ['patientId', 'contact'],
  contract: ['responsible', 'due'],
  shift: ['responsible', 'starts', 'ends'],
  policy: ['contact'],
  incident: ['responsible', 'due'],
  arrival: ['patientId'],
  wait: ['patientId', 'due'],
  booking: ['roomId', 'starts', 'ends'],
  leave: ['responsible', 'starts', 'ends'],
  expense: ['center', 'amount', 'due'],
  commission: ['responsible', 'amount', 'due'],
  package: ['patientId', 'quantity', 'amount'],
  service: ['amount', 'minutes'],
  stock: ['quantity', 'minimum', 'batch', 'due'],
};
const names = {
  title: 'Título ou nome',
  detail: 'Descrição',
  contact: 'Canal do encarregado de dados',
  responsible: 'Responsável ou profissional',
  due: 'Data de referência',
  patientId: 'Paciente',
  roomId: 'Sala',
  starts: 'Início',
  ends: 'Fim',
  center: 'Centro de custo',
  amount: 'Valor total (R$)',
  minutes: 'Duração em minutos',
  quantity: 'Quantidade',
  minimum: 'Estoque mínimo',
  batch: 'Lote',
  response: 'Resposta ou justificativa',
  units: 'Unidades movimentadas',
};
const purposes = {
  access: 'Cópia dos dados',
  correct: 'Correção',
  delete: 'Exclusão',
  export: 'Portabilidade',
  sharing: 'Compartilhamentos',
  withdraw: 'Revogação',
};
const money = (v) => (v / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const date = (v) => new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const active = (r) => ['open', 'start'].includes(r.state);
export async function operationsPage(
  area,
  { owner, canWrite, el, button, form, request, directory, field },
) {
  const groups = owner ? ownerGroups : { Recepção: ['arrival', 'wait'] };
  const host = el('div', undefined, 'stack');
  area.append(host);
  let tab = owner ? 'privacy' : 'arrival',
    snapshot,
    patients,
    revision = 0;
  const errors = el('p');
  errors.setAttribute('role', 'alert');
  const run = (fn) => async (e) => {
    errors.textContent = '';
    try {
      await fn(e);
    } catch (err) {
      errors.textContent = err.message;
    }
  };
  const save = async (input) => {
    await request('operations', 'POST', input);
    await refresh();
  };
  async function refresh(background = false) {
    const currentTab = tab;
    const seq = ++revision;
    const data = await request('operations');
    if (seq !== revision || !host.isConnected) return;
    if (data.items.some((r) => r.patientId))
      patients = new Map((await directory('patients')).map((r) => [r.id, r.data.name]));
    if (seq !== revision || !host.isConnected) return;
    if (
      background === true &&
      (tab !== currentTab ||
        host.querySelector('form, :focus, [data-history]') ||
        host.querySelector('input')?.value ||
        host.querySelector('select')?.selectedIndex)
    )
      return;
    snapshot = data;
    render();
  }
  function render() {
    const { items, sessions } = snapshot;
    const rooms = items.filter((r) => r.category === 'room' && active(r));
    const entries = items.filter((r) => r.category === tab);
    const summary = el('div', undefined, 'ops-summary');
    const pending = (key) => items.filter((r) => r.category === key && active(r));
    for (const [label, value, key] of [
      ['Lista de espera', pending('wait').length, 'wait'],
      ['Pedidos de dados', pending('privacy').length, 'privacy'],
      [
        'Aguardando atendimento',
        pending('arrival').filter((r) => r.state === 'open').length,
        'arrival',
      ],
      [
        'Despesas em aberto',
        money(pending('expense').reduce((n, r) => n + r.amount, 0)),
        'expense',
      ],
      ['Estoque baixo', pending('stock').filter((r) => r.quantity <= r.minimum).length, 'stock'],
    ]) {
      if (owner && key === 'wait') continue;
      if (!owner && !['arrival', 'wait'].includes(key)) continue;
      const b = button('', () => {
        tab = key;
        render();
      });
      b.append(el('span', label), el('strong', value));
      summary.append(b);
    }
    const tabs = el('div', undefined, 'actions');
    const section = Object.keys(groups).find((g) => groups[g].includes(tab));
    for (const [g, keys] of Object.entries(groups))
      tabs.append(
        button(
          g,
          () => {
            tab = keys[0];
            render();
          },
          section === g,
        ),
      );
    const sub = el('div', undefined, 'actions');
    for (const k of groups[section])
      sub.append(
        button(
          labels[k],
          () => {
            tab = k;
            render();
          },
          tab === k,
        ),
      );
    const heading = el('div', undefined, 'toolbar');
    heading.append(el('h2', labels[tab]), button('Atualizar', run(refresh)));
    const editor = el('div'),
      list = el('div', undefined, 'stack');
    host.replaceChildren(summary, tabs, sub, heading, errors, editor, list);
    if (tab === 'receivables') {
      list.append(el('p', 'Conferindo cobranças e pagamentos…'));
      run(async () => {
        const charges = await directory('billing');
        if (!list.isConnected) return;
        const today = new Date();
        const local = new Date(today.getTime() - today.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 10);
        const unpaid = charges
          .filter((r) => r.data.status !== 'cancelled' && r.data.amount > r.paid)
          .sort((a, b) => a.data.dueDate.localeCompare(b.data.dueDate));
        const total = (rs) => rs.reduce((sum, r) => sum + r.data.amount - r.paid, 0);
        const late = unpaid.filter((r) => r.data.dueDate < local);
        const totals = el('div', undefined, 'ops-summary');
        for (const [label, value] of [
          ['Em aberto', money(total(unpaid))],
          ['Vencido', money(total(late))],
          ['Vence hoje', money(total(unpaid.filter((r) => r.data.dueDate === local)))],
          [
            'Parcela vencida do saldo',
            total(unpaid)
              ? (total(late) / total(unpaid)).toLocaleString('pt-BR', {
                  style: 'percent',
                  maximumFractionDigits: 1,
                })
              : '—',
          ],
        ]) {
          const card = el('div', undefined, 'card');
          card.append(el('p', label), el('strong', value));
          totals.append(card);
        }
        const overdue = el('input');
        overdue.type = 'checkbox';
        const label = el('label', 'Mostrar apenas vencidas');
        label.prepend(overdue);
        editor.append(
          totals,
          el(
            'p',
            'Saldo atual por vencimento, descontados os pagamentos parciais. Registre as baixas em Recebimentos.',
          ),
          label,
        );
        const draw = () => {
          list.replaceChildren();
          for (const { data, paid } of overdue.checked ? late : unpaid) {
            const card = el('article', undefined, 'card toolbar');
            card.append(
              el('h3', data.description),
              el('strong', money(data.amount - paid)),
              el(
                'span',
                (data.dueDate < local ? 'Vencida · ' : 'Vencimento · ') +
                  data.dueDate.split('-').reverse().join('/'),
              ),
            );
            list.append(card);
          }
          if (!list.childElementCount) list.append(el('p', 'Nenhuma cobrança nesta seleção.'));
        };
        overdue.onchange = draw;
        draw();
      })();
      return;
    }
    if (tab === 'cashflow') {
      const month = el('input');
      month.type = 'month';
      month.setAttribute('aria-label', 'Competência');
      const period = (v) => {
        const d = new Date(v);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      };
      month.value = period(Date.now());
      editor.append(
        month,
        el(
          'p',
          'Recebimentos pela data do pagamento e saídas pela data de baixa, no horário deste aparelho. Valores registrados em pacotes não contam como recebimento.',
        ),
      );
      list.append(el('p', 'Buscando pagamentos…'));
      run(async () => {
        const payments = await directory('payments');
        if (!list.isConnected) return;
        function drawFlow() {
          const data = payments
            .filter((r) => period(r.data.paidAt) === month.value)
            .map(({ data }) => ({
              at: data.paidAt,
              title: {
                cash: 'Dinheiro',
                pix: 'Pix',
                card: 'Cartão',
                transfer: 'Transferência',
                other: 'Outro',
              }[data.method],
              amount: data.amount,
            }));
          for (const r of items)
            if (
              ['expense', 'commission'].includes(r.category) &&
              r.state === 'complete' &&
              period(r.at) === month.value
            )
              data.push({
                at: r.at,
                title: r.title + ' · ' + (r.center ?? r.responsible),
                amount: -r.amount,
              });
          let input = 0,
            output = 0;
          for (const r of data)
            if (r.amount > 0) input += r.amount;
            else output -= r.amount;
          const totals = el('div', undefined, 'ops-summary');
          for (const [k, n] of [
            ['Recebido', input],
            ['Pago', output],
            ['Saldo do mês', input - output],
          ]) {
            const a = el('div', undefined, 'card');
            a.append(el('p', k), el('strong', money(n)));
            totals.append(a);
          }
          list.replaceChildren(totals);
          for (const r of data.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
            const a = el('article', undefined, 'card toolbar');
            a.append(el('strong', money(r.amount)), el('span', r.title), el('small', date(r.at)));
            list.append(a);
          }
          if (!data.length) list.append(el('p', 'Nenhuma movimentação neste mês.'));
        }
        month.onchange = drawFlow;
        drawFlow();
      })();
      return;
    }
    if (tab === 'sessions') {
      for (const s of sessions) {
        const a = el('article', undefined, 'card stack');
        a.append(
          el('h3', s.name + (s.current ? ' · Esta sessão' : '')),
          el(
            'p',
            'Última atividade · ' +
              date(s.last) +
              ' · ' +
              (s.mfa ? 'Segundo fator ativo' : 'Sem segundo fator'),
          ),
        );
        if (!s.current)
          a.append(
            button(
              'Encerrar sessão',
              run(async () => {
                if (confirm('Encerrar esta sessão de ' + s.name + '?'))
                  await save({ action: 'revoke', id: s.id });
              }),
            ),
          );
        list.append(a);
      }
      return;
    }
    const hints = {
      notice:
        'Consulte quando cada paciente registrou a leitura. O registro de leitura não é uma autorização de tratamento.',
      retention:
        'Informe a categoria documental, o critério de guarda e a data da próxima revisão. A revisão é manual e preserva os documentos.',
      guardian:
        'Confira a documentação antes de registrar o vínculo. Este cadastro não concede acesso ao portal.',
      sharing:
        'Registre o destinatário, a finalidade e a data do compartilhamento. Evite transcrever conteúdo do prontuário.',
      contract:
        'Descreva o vínculo, a especialidade e o registro profissional. Indique quando revisar o contrato.',
      shift: 'Organize as jornadas da equipe. A agenda de consultas continua independente.',
      leave: 'Registre férias ou folgas. Revise também os horários na agenda.',
      arrival:
        'Registre a chegada e inicie o atendimento pela fila. A fila é atualizada a cada 30 segundos quando você não está interagindo com ela.',
      stock: 'Registre cada lote separadamente para acompanhar validade, saídas e reposições.',
      commission: 'Registre cada repasse pelo valor devido. A baixa entra no fluxo de caixa.',
    };
    if (hints[tab]) host.insertBefore(el('p', hints[tab]), editor);
    const captions = {
      guardian: {
        title: 'Nome do responsável',
        contact: 'Contato',
        detail: 'Vínculo e comprovação',
      },
      retention: {
        title: 'Categoria documental',
        due: 'Revisar em',
        detail: 'Prazo e critério de guarda',
      },
      sharing: {
        title: 'Destinatário',
        due: 'Data do compartilhamento',
        detail: 'Finalidade e dados compartilhados',
      },
      contract: { due: 'Revisar em' },
      stock: { due: 'Validade' },
      expense: { due: 'Vencimento' },
      commission: { due: 'Vencimento' },
      incident: { due: 'Prazo para revisão' },
      wait: { due: 'Data desejada' },
    };
    const caption = (k) => captions[tab]?.[k] ?? names[k];
    function edit(row, decision) {
      const panel = el('div', undefined, 'card stack');
      editor.replaceChildren(panel);
      panel.append(el('h3', row ? title(row) : 'Novo registro · ' + labels[tab]));
      if (tab === 'privacy')
        panel.append(
          el(
            'p',
            'O paciente verá esta resposta. Verifique a identidade e a finalidade antes de compartilhar dados. A conclusão não altera o prontuário.',
          ),
        );
      if (tab === 'policy')
        panel.append(el('p', 'O aviso ativo mais recente será exibido no portal do paciente.'));
      const keys = row
        ? ['consume', 'restock'].includes(decision)
          ? ['quantity', 'detail']
          : ['detail']
        : ['title', ...(fields[tab] ?? []), 'detail'];
      const specs = keys.map((k) => {
        const options =
          k === 'patientId'
            ? [...patients].map(([id, name]) => [id, name])
            : k === 'roomId'
              ? rooms.map((r) => [r.id, r.title])
              : null;
        const type = options
          ? 'select'
          : k === 'detail'
            ? 'textarea'
            : k === 'due'
              ? 'date'
              : ['starts', 'ends'].includes(k)
                ? 'datetime-local'
                : k === 'amount'
                  ? 'money'
                  : ['quantity', 'minimum', 'minutes'].includes(k)
                    ? 'number'
                    : 'text';
        return field(
          k,
          row && k === 'detail' ? 'Justificativa ou resposta' : caption(k),
          type,
          true,
          options ? [['', 'Selecione'], ...options] : undefined,
        );
      });
      form(panel, specs, {}, row ? 'Confirmar alteração' : 'Salvar registro', async (values) => {
        for (const k of keys) {
          if (['minutes', 'quantity', 'minimum'].includes(k)) values[k] = Number(values[k]);
          if (k === 'amount') values[k] = Math.round(Number(values[k]) * 100);
          if (['starts', 'ends'].includes(k)) values[k] = new Date(values[k]).toISOString();
        }
        await save(
          row
            ? { action: 'update', id: row.id, version: row.version, decision, ...values }
            : { action: 'create', item: { category: tab, ...values } },
        );
      });
      panel.append(button('Voltar', () => editor.replaceChildren()));
      panel.querySelector('input,textarea,select')?.focus();
    }
    if (canWrite && !['privacy', 'notice'].includes(tab))
      heading.append(
        button(
          'Adicionar',
          run(async () => {
            const selected = tab;
            if (fields[tab]?.includes('patientId'))
              patients = new Map(
                (await directory('patients'))
                  .filter((r) => r.data.status === 'active')
                  .map((r) => [r.id, r.data.name]),
              );
            if (selected !== tab) return;
            if (tab === 'booking' && !rooms.length)
              throw Error('Cadastre uma sala em Estrutura antes de reservar.');
            edit();
          }),
          true,
        ),
      );
    function title(r) {
      if (r.category === 'notice')
        return items.find((x) => x.id === r.policyId)?.title ?? 'Aviso de privacidade';
      return tab === 'privacy' ? purposes[r.title] + ' · ' + r.id : r.title;
    }
    function details(r) {
      const a = el('article', undefined, 'card stack');
      const state = {
        open: 'Em aberto',
        start: 'Em andamento',
        complete: 'Concluído',
        cancel: 'Encerrado',
      };
      a.append(
        el('small', state[r.state] + ' · ' + date(r.at) + ' · Versão ' + r.version),
        el('h3', title(r)),
        el('p', r.category === 'notice' ? 'Leitura registrada · ' + r.policyId : r.detail),
      );
      if (r.patientId)
        a.append(el('p', 'Paciente · ' + (patients?.get(r.patientId) ?? r.patientId)));
      for (const k of [...(fields[r.category] ?? []), 'response', 'units']) {
        if (k === 'patientId' || r[k] == null) continue;
        const value =
          k === 'amount'
            ? money(r[k])
            : k === 'roomId'
              ? items.find((x) => x.id === r[k])?.title
              : k === 'due'
                ? r[k].split('-').reverse().join('/')
                : ['starts', 'ends'].includes(k)
                  ? date(r[k])
                  : r[k];
        a.append(el('p', caption(k) + ' · ' + value));
      }
      if (r.category === 'stock' && r.quantity <= r.minimum)
        a.append(el('strong', 'Repor estoque'));
      if (
        active(r) &&
        r.due &&
        ['stock', 'incident', 'expense', 'commission', 'contract', 'retention'].includes(r.category)
      ) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const days = Math.round((new Date(r.due + 'T00:00:00') - today) / 86400000);
        if (days <= 7)
          a.append(
            el(
              'strong',
              caption('due') +
                ' · ' +
                (days < 0
                  ? 'há ' + -days + ' dia(s)'
                  : days === 0
                    ? 'hoje'
                    : 'em ' + days + ' dia(s)'),
              'ops-alert',
            ),
          );
      }
      return a;
    }
    const search = field('filter', 'Pesquisar nesta seção', 'search', false);
    const input = el('input');
    input.type = search.type;
    input.placeholder = search.label;
    input.setAttribute('aria-label', search.label);
    const filter = el('select');
    filter.setAttribute('aria-label', 'Exibir registros');
    for (const label of ['Em aberto', 'Encerrados', 'Todos']) filter.append(el('option', label));
    const filters = el('div', undefined, 'grid');
    if (tab === 'notice') filter.selectedIndex = 1;
    filters.append(input, filter);
    host.insertBefore(filters, list);
    function draw() {
      list.replaceChildren();
      for (const r of entries) {
        if (filter.selectedIndex !== 2 && active(r) !== (filter.selectedIndex === 0)) continue;
        const a = details(r);
        if (!a.textContent.toLowerCase().includes(input.value.trim().toLowerCase())) continue;
        const actions = el('div', undefined, 'actions');
        if (canWrite && active(r)) {
          const action = (name, d) => actions.append(button(name, () => edit(r, d)));
          if (['privacy', 'incident', 'arrival', 'wait'].includes(tab) && r.state === 'open')
            action(tab === 'arrival' ? 'Iniciar atendimento' : 'Iniciar análise', 'start');
          if (['stock', 'package'].includes(tab))
            action(tab === 'stock' ? 'Registrar saída' : 'Usar sessões', 'consume');
          if (tab === 'stock') action('Registrar entrada', 'restock');
          if (
            [
              'expense',
              'commission',
              'privacy',
              'incident',
              'arrival',
              'wait',
              'booking',
              'leave',
            ].includes(tab)
          )
            action(
              ['expense', 'commission'].includes(tab) ? 'Registrar pagamento' : 'Concluir',
              'complete',
            );
          action('Encerrar', 'cancel');
        }
        actions.append(
          button(
            'Histórico',
            run(async () => {
              const data = await request('operations?history=' + r.id);
              if (!a.isConnected) return;
              editor.replaceChildren(
                button('Fechar histórico', () => editor.replaceChildren()),
                ...data.items.map(details),
              );
              editor.firstChild.dataset.history = 'true';
              editor.scrollIntoView();
            }),
          ),
        );
        a.append(actions);
        list.append(a);
      }
      if (!list.childElementCount) list.append(el('p', 'Nenhum registro nesta seleção.', 'card'));
    }
    input.oninput = draw;
    filter.onchange = draw;
    draw();
  }
  await refresh();
  // A fila só atualiza quando a tela está visível e o operador não está editando.
  function schedule() {
    setTimeout(async () => {
      if (!host.isConnected) return;
      if (
        !document.hidden &&
        tab === 'arrival' &&
        !host.querySelector('form') &&
        !host.querySelector('input')?.value &&
        !host.querySelector('select')?.selectedIndex &&
        !host.querySelector(':focus') &&
        !host.querySelector('button[data-history]')
      ) {
        try {
          await refresh(true);
        } catch (e) {
          errors.textContent = e.message;
        }
      }
      if (host.isConnected) schedule();
    }, 30000);
  }
  schedule();
}
