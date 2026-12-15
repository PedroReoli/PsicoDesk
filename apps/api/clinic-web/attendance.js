const kinds = {
  individual: 'Individual',
  couple: 'Casal',
  family: 'Família',
  group: 'Grupo',
  assessment: 'Avaliação',
};
const columns = {
  scheduled: 'Agendados',
  confirmed: 'Confirmados',
  completed: 'Realizados',
  no_show: 'Faltas',
  cancelled: 'Cancelados',
};
const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
function el(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
function field(parent, key, label, type) {
  const wrap = el('label', label);
  const input = el(type === 'select' ? 'select' : 'input');
  input.name = key;
  if (type !== 'select') {
    input.type = type;
    input.required = true;
  }
  wrap.append(input);
  parent.append(wrap);
  return input;
}
function selectOptions(input, label, items) {
  const entries = Array.from(items).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  input.replaceChildren(new Option(label, ''));
  for (const [key, title] of entries) input.add(new Option(title, key));
}
function totals(rows) {
  const counts = { scheduled: 0, confirmed: 0, completed: 0, no_show: 0, cancelled: 0 };
  for (const row of rows) counts[row.status] += row.count;
  const outcomes = counts.completed + counts.no_show;
  const all = Object.values(counts).reduce((a, b) => a + b, 0);
  return {
    counts,
    all,
    noShow: outcomes ? percent.format(counts.no_show / outcomes) : '—',
    cancelled: all ? percent.format(counts.cancelled / all) : '—',
  };
}
function labelDate(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}
export function attendanceReport(root, load) {
  root.classList.add('hl-attendance');
  const form = el('form');
  const from = field(form, 'from', 'Início', 'date'),
    to = field(form, 'to', 'Fim (inclusive)', 'date');
  const now = new Date();
  from.value = labelDate(new Date(now.getFullYear(), now.getMonth(), 1));
  to.value = labelDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  const submit = el('button', 'Consultar período');
  submit.type = 'submit';
  form.append(submit);
  const feedback = el('p');
  feedback.setAttribute('role', 'status');
  const filters = el('div');
  const person = field(filters, 'professional', 'Profissional', 'select');
  const kind = field(filters, 'kind', 'Tipo de atendimento', 'select');
  const results = el('section');
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  root.replaceChildren(
    el('h2', 'Comparecimento e faltas'),
    el(
      'p',
      'Por início do atendimento no fuso deste dispositivo (' +
        zone +
        '). Cada agendamento conta uma vez.',
    ),
    form,
    feedback,
    filters,
    results,
  );
  let items = [];
  function render() {
    results.replaceChildren();
    const selected = items.filter(
      (r) =>
        (!person.value || person.value === r.professionalId) &&
        (!kind.value || kind.value === r.kind),
    );
    if (!selected.length) {
      results.append(el('p', 'Nenhum agendamento neste recorte.'));
      return;
    }
    const { counts, all, noShow, cancelled } = totals(selected);
    const stats = el('div');
    for (const [title, value] of [
      ['Total', all],
      ['Realizados', counts.completed],
      ['Taxa de faltas', noShow],
      ['Taxa de cancelamento', cancelled],
    ]) {
      const block = el('div');
      block.append(el('span', title), el('strong', value));
      stats.append(block);
    }
    results.append(
      stats,
      el(
        'p',
        'Faltas sobre realizados e faltas. Cancelamentos sobre o total. O traço indica que não há base para calcular a taxa.',
      ),
    );
    const table = el('table');
    table.append(el('caption', 'Situação atual dos agendamentos'));
    const head = table.createTHead().insertRow();
    for (const text of ['Profissional', ...Object.values(columns), 'Total', 'Taxa de faltas']) {
      const th = el('th', text);
      th.scope = 'col';
      head.append(th);
    }
    const body = table.createTBody();
    function row(parent, name, data) {
      const tr = parent.insertRow();
      const title = el('th', name);
      title.scope = 'row';
      tr.append(title);
      const { counts, all, noShow } = totals(data);
      for (const number of [...Object.values(counts), all, noShow]) tr.append(el('td', number));
    }
    const grouped = new Map();
    for (const item of selected) {
      if (!grouped.has(item.professionalId)) grouped.set(item.professionalId, []);
      grouped.get(item.professionalId).push(item);
    }
    for (const opt of person.options)
      if (grouped.has(opt.value)) row(body, opt.text, grouped.get(opt.value));
    row(table.createTFoot(), 'Total', selected);
    const scroll = el('section');
    scroll.tabIndex = 0;
    scroll.append(table);
    results.append(scroll);
  }
  function reset() {
    items = [];
    filters.hidden = true;
    results.replaceChildren();
    feedback.textContent = '';
  }
  async function refresh() {
    if (submit.disabled) return;
    reset();
    const start = new Date(from.value + 'T00:00:00'),
      end = new Date(to.value + 'T00:00:00');
    end.setDate(end.getDate() + 1);
    if (!(end > start) || end - start > 366 * 86400000) {
      feedback.textContent = 'Informe um período válido de até 366 dias.';
      return;
    }
    submit.disabled = from.disabled = to.disabled = true;
    feedback.textContent = 'Calculando indicadores…';
    try {
      items = (await load({ from: start.toISOString(), to: end.toISOString() })).items;
      selectOptions(
        person,
        'Todos os profissionais',
        new Map(
          items.map((r) => [
            r.professionalId,
            r.professional + ' · ' + r.professionalId.slice(0, 8),
          ]),
        ),
      );
      selectOptions(kind, 'Todos os tipos', new Map(items.map((r) => [r.kind, kinds[r.kind]])));
      filters.hidden = !items.length;
      feedback.textContent = '';
      render();
    } catch (error) {
      reset();
      feedback.textContent = error.message || 'Não foi possível gerar o relatório.';
    } finally {
      submit.disabled = from.disabled = to.disabled = false;
    }
  }
  form.addEventListener('input', reset);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void refresh();
  });
  filters.addEventListener('change', render);
  void refresh();
}
