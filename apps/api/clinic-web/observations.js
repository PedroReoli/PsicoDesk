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
export function observationBoard(root, { patientName, canWrite, list, save }) {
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
        content.replaceChildren();
        header.hidden = false;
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
  async function load() {
    header.hidden = false;
    content.replaceChildren();
    let before;
    const events = [];
    do {
      const page = await list(before);
      if (!root.isConnected) return;
      events.push(...page.items);
      before = page.next;
    } while (before);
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
