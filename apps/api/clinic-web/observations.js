function el(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
function dateLabel(value) {
  return value.split('-').reverse().join('/');
}
function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function scaled(value) {
  const [whole, fraction = ''] = value.split('.');
  // The schema limits values to nine whole and six fractional digits.
  // Even the difference of the two extremes fits in a safe integer.
  return Number(whole + fraction.padEnd(6, '0'));
}
export function measurementDelta(first, last) {
  const delta = scaled(last) - scaled(first);
  const digits = (delta < 0 ? -delta : delta).toString().padStart(7, '0');
  const fraction = digits.slice(-6).replace(/0+$/, '');
  return (delta < 0 ? '-' : '') + digits.slice(0, -6) + (fraction ? '.' + fraction : '');
}
function deltaLabel(value) {
  return (Number(value) > 0 ? '+' : '') + value.replace('-', '−').replace('.', ',');
}
function field(form, key, label, max, value = '', type = 'text') {
  const wrapper = el('label', label);
  const input = el(type === 'textarea' ? 'textarea' : 'input');
  if (type !== 'textarea') input.type = type;
  input.name = key;
  input.maxLength = max;
  input.required = key !== 'context';
  input.value = value;
  wrapper.append(input);
  form.append(wrapper);
  return input;
}
function plot(rows) {
  const figure = el('figure');
  figure.className = 'hl-measure-plot';
  const svg = (tag, props) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(props)) node.setAttribute(key, String(value));
    return node;
  };
  const graph = svg('svg', {
    viewBox: '0 0 480 132',
    role: 'img',
    'aria-label': 'Medidas por data. Valores detalhados no histórico abaixo.',
  });
  const start = Date.parse(rows[0].observedOn);
  const end = Date.parse(rows.at(-1).observedOn);
  const values = rows.map((row) => scaled(row.value));
  let low = 0,
    high = 0;
  values.forEach((v, i) => {
    if (v < values[low]) low = i;
    if (v > values[high]) high = i;
  });
  const span = values[high] - values[low];
  const positions = rows.map((row, i) => [
    9 + (462 * (Date.parse(row.observedOn) - start)) / (end - start),
    span ? 122 - (112 * (values[i] - values[low])) / span : 66,
  ]);
  for (const y of [10, 66, 122])
    graph.append(
      svg('line', { x1: 9, x2: 471, y1: y, y2: y, stroke: '#c3cfe7', 'stroke-dasharray': '5 4' }),
    );
  // Repeated days provide no intraday ordering. Show points alone in this case.
  const distinct = new Set(rows.map((r) => r.observedOn)).size === rows.length;
  if (distinct)
    graph.append(
      svg('polyline', {
        points: positions.map((pair) => pair.join(',')).join(' '),
        fill: 'none',
        stroke: '#354fce',
        'stroke-width': 3,
        'stroke-linejoin': 'round',
      }),
    );
  positions.forEach(([cx, cy], index) => {
    const row = rows[index];
    const point = svg('circle', {
      cx,
      cy,
      r: 5,
      fill: '#354fce',
      stroke: 'white',
      'stroke-width': 1.5,
    });
    const title = svg('title', {});
    title.textContent =
      dateLabel(row.observedOn) + ' · ' + row.value.replace('.', ',') + ' ' + row.unit;
    point.append(title);
    graph.append(point);
  });
  const dates = el('div');
  dates.append(
    el('small', dateLabel(rows[0].observedOn)),
    el('small', dateLabel(rows.at(-1).observedOn)),
  );
  const label = (i) => rows[i].value.replace('.', ',') + ' ' + rows[i].unit;
  figure.append(
    el(
      'figcaption',
      rows.length +
        ' medidas válidas · ' +
        (span
          ? 'mínima ' + label(low) + ' · máxima ' + label(high)
          : 'valor constante ' + label(low)),
    ),
    graph,
    dates,
  );
  if (!distinct) figure.append(el('small', 'Há datas repetidas. Pontos iguais podem se sobrepor.'));
  return figure;
}
export function observationBoard(root, { patientName, canWrite, list, save, compare }) {
  root.classList.add('hl-follow');
  const header = el('div');
  header.className = 'hl-follow-bar';
  const content = el('section');
  const status = el('p');
  status.setAttribute('role', 'status');
  root.replaceChildren(
    el('h2', 'Medidas de acompanhamento · ' + patientName),
    el(
      'p',
      'Somente medidas estruturadas. A equipe vinculada pode consultar estes dados. Confira o método e a unidade antes de comparar.',
    ),
    header,
    status,
    content,
  );
  let busy = false;
  async function run(work) {
    if (busy) return;
    busy = true;
    root.setAttribute('aria-busy', 'true');
    status.textContent = '';
    try {
      await work();
    } catch (error) {
      if (
        [401, 403].includes(error.status) ||
        ['INVALID_SESSION', 'FORBIDDEN'].includes(error.code)
      ) {
        root.replaceChildren(el('p', 'Acesso encerrado. Reabra o prontuário.'));
        return;
      }
      status.textContent = error.message || 'Falha ao consultar as medidas.';
    } finally {
      busy = false;
      root.removeAttribute('aria-busy');
    }
  }
  function button(label, work) {
    const btn = el('button', label);
    btn.type = 'button';
    btn.addEventListener('click', () => run(work));
    return btn;
  }
  function edit(sample, voiding = false) {
    header.hidden = true;
    const form = el('form');
    form.append(el('h3', voiding ? 'Invalidar lançamento' : 'Nova medida'));
    if (voiding) {
      form.append(
        el(
          'p',
          sample.indicator +
            ' · ' +
            sample.value.replace('.', ',') +
            ' ' +
            sample.unit +
            ' · ' +
            dateLabel(sample.observedOn) +
            ' · ' +
            sample.method,
        ),
        el(
          'p',
          'A medida continuará no histórico. Para corrigir, registre outra medida depois da invalidação.',
        ),
      );
      field(form, 'reason', 'Justificativa', 1000, '', 'textarea');
    } else {
      field(form, 'indicator', 'Indicador ou domínio', 120, sample?.indicator);
      field(form, 'method', 'Método, instrumento e versão ou fonte', 160, sample?.method);
      field(form, 'unit', 'Unidade', 40, sample?.unit);
      const value = field(form, 'value', 'Valor numérico', 17);
      value.inputMode = 'decimal';
      value.pattern = '-?(0|[1-9][0-9]{0,8})([.,][0-9]{1,6})?';
      value.title = 'Até nove dígitos inteiros e seis decimais, sem separador de milhar';
      field(form, 'observedOn', 'Data da medida', 10, today(), 'date').max = today();
      field(form, 'context', 'Contexto da medida (opcional)', 1000, '', 'textarea');
    }
    const submit = el('button', voiding ? 'Confirmar invalidação' : 'Registrar medida');
    submit.type = 'submit';
    form.append(submit, button('Voltar sem salvar', load));
    const requestId = crypto.randomUUID();
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void run(async () => {
        const values = Object.fromEntries(new FormData(form));
        if (!voiding) values.value = values.value.replace(',', '.');
        await save({
          requestId,
          ...(voiding ? { action: 'void', voids: sample.id } : { action: 'measure' }),
          ...values,
        });
        await load();
      });
    });
    content.replaceChildren(form);
    form.querySelector('input,textarea').focus();
  }
  async function history() {
    let before;
    const events = [];
    do {
      const page = await list(before);
      if (!root.isConnected) return;
      events.push(...page.items);
      before = page.next;
    } while (before);
    return events;
  }
  function comparison(active) {
    const panel = el('section');
    panel.setAttribute(
      'aria-label',
      'Comparar ' + active[0].indicator + ' · ' + active[0].method + ' · ' + active[0].unit,
    );
    const rows = active.slice().reverse();
    const figure = plot(rows);
    const points = figure.querySelectorAll('circle');
    const controls = el('div');
    controls.className = 'hl-follow-filters';
    const result = el('p');
    result.setAttribute('aria-live', 'polite');
    function picker(title) {
      const label = el('label', title);
      const select = el('select');
      select.add(new Option('Selecione', ''));
      for (const row of rows) {
        const text =
          dateLabel(row.observedOn) +
          ' · ' +
          row.value.replace('.', ',') +
          ' ' +
          row.unit +
          ' · ' +
          row.author +
          ' · ' +
          new Date(row.createdAt).toLocaleString('pt-BR');
        select.add(new Option(text, row.id));
      }
      select.addEventListener('change', markSelection);
      label.append(select);
      controls.append(label);
      return select;
    }
    const start = picker('Medida inicial'),
      end = picker('Medida final');
    if (rows[0].observedOn !== rows[1].observedOn) start.value = rows[0].id;
    if (rows.at(-1).observedOn !== rows.at(-2).observedOn) end.value = rows.at(-1).id;
    function markSelection() {
      result.textContent = '';
      points.forEach((point, i) => {
        const selected = rows[i].id === start.value || rows[i].id === end.value;
        point.setAttribute('r', selected ? '7' : '5');
        point.setAttribute('stroke', selected ? '#18233d' : 'white');
        point.setAttribute('fill', selected ? 'white' : '#354fce');
        point.setAttribute('stroke-width', selected ? '3' : '1.5');
      });
    }
    markSelection();
    const check = button('Comparar medidas', async () => {
      result.textContent = '';
      const first = rows.find((r) => r.id === start.value),
        last = rows.find((r) => r.id === end.value);
      if (!first || !last || first.observedOn >= last.observedOn) {
        result.textContent = 'Escolha uma medida inicial e outra de data posterior.';
        return;
      }
      const delta = measurementDelta(first.value, last.value);
      let valid;
      if (compare) {
        try {
          const pair = await compare(first.id, last.id);
          valid =
            pair.first === first.id &&
            pair.last === last.id &&
            pair.unit === first.unit &&
            pair.delta === delta;
        } catch (error) {
          if (error.status !== 404) throw error;
          valid = false;
        }
      } else {
        const current = await history();
        if (!current) return;
        valid = [first, last].every(
          (row) =>
            current.some((r) => r.action === 'measure' && r.id === row.id) &&
            !current.some((r) => r.action === 'void' && r.voids === row.id),
        );
      }
      if (!valid) {
        await load();
        status.textContent = 'As medidas mudaram. Confira o histórico atualizado.';
        return;
      }
      if (start.value === first.id && end.value === last.id)
        result.textContent =
          dateLabel(first.observedOn) +
          ' · ' +
          first.value.replace('.', ',') +
          ' ' +
          first.unit +
          ' → ' +
          dateLabel(last.observedOn) +
          ' · ' +
          last.value.replace('.', ',') +
          ' ' +
          last.unit +
          ' · Diferença ' +
          deltaLabel(delta) +
          ' ' +
          first.unit;
    });
    panel.append(figure, controls, check, result);
    return panel;
  }
  async function load() {
    header.hidden = false;
    content.replaceChildren();
    const events = await history();
    if (!events) return;
    const voids = new Map(
      events.filter((row) => row.action === 'void').map((row) => [row.voids, row]),
    );
    const groups = new Map();
    for (const row of events) {
      if (row.action !== 'measure') continue;
      const key = JSON.stringify([row.indicator, row.method, row.unit]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    if (!groups.size) content.append(el('p', 'Nenhuma medida estruturada registrada.'));
    for (const rows of groups.values()) {
      rows.sort((a, b) => b.observedOn.localeCompare(a.observedOn));
      const sample = rows[0];
      const card = el('article');
      card.append(el('h3', sample.indicator + ' · ' + sample.unit), el('p', sample.method));
      const active = rows.filter((row) => !voids.has(row.id));
      if (active.length > 1) {
        const first = active.at(-1),
          last = active[0];
        const ambiguous =
          first.observedOn === active.at(-2).observedOn || last.observedOn === active[1].observedOn;
        card.append(
          el(
            'strong',
            ambiguous
              ? 'Há mais de uma medida na data inicial ou final. Confira os valores abaixo.'
              : 'Variação de ' +
                  dateLabel(first.observedOn) +
                  ' a ' +
                  dateLabel(last.observedOn) +
                  ' · ' +
                  deltaLabel(measurementDelta(first.value, last.value)) +
                  ' ' +
                  sample.unit,
          ),
        );
      }
      if (active.length > 1 && active.at(-1).observedOn !== active[0].observedOn)
        card.append(comparison(active));
      if (canWrite) card.append(button('Repetir medida', () => edit(sample)));
      for (const row of rows) {
        const cancelled = voids.get(row.id);
        const item = el('section');
        const title =
          dateLabel(row.observedOn) + ' · ' + row.value.replace('.', ',') + ' ' + row.unit;
        item.append(
          el(cancelled ? 's' : 'strong', title),
          el(
            'small',
            'Registro de ' + row.author + ' · ' + new Date(row.createdAt).toLocaleString('pt-BR'),
          ),
        );
        if (row.context) item.append(el('p', row.context));
        if (cancelled)
          item.append(
            el(
              'p',
              'Invalidada por ' +
                cancelled.author +
                ' em ' +
                new Date(cancelled.createdAt).toLocaleString('pt-BR') +
                ' · ' +
                cancelled.reason,
            ),
          );
        else if (canWrite && row.own) item.append(button('Invalidar', () => edit(row, true)));
        card.append(item);
      }
      content.append(card);
    }
  }
  if (canWrite) header.append(button('Nova medida', () => edit()));
  header.append(button('Atualizar medidas', load));
  void run(load);
}
