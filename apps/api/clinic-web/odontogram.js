// FDI quadrants viewed facing the patient. Blank teeth have no entry in this visit.
const rows = [
  ['Permanentes superiores', '18 17 16 15 14 13 12 11', '21 22 23 24 25 26 27 28'],
  ['Decíduos superiores', '55 54 53 52 51', '61 62 63 64 65'],
  ['Decíduos inferiores', '85 84 83 82 81', '71 72 73 74 75'],
  ['Permanentes inferiores', '48 47 46 45 44 43 42 41', '31 32 33 34 35 36 37 38'],
];
const teeth = new Set(rows.flatMap(([, a, b]) => (a + ' ' + b).split(' ')));
const whole = 'Elemento inteiro';
function surfaces(tooth) {
  return [
    'Mesial',
    'Distal',
    'Vestibular',
    '1256'.includes(tooth[0]) ? 'Palatina' : 'Lingual',
    Number(tooth[1]) <= 3 ? 'Incisal' : 'Oclusal',
  ];
}
export function chartIssue(text) {
  if (!text || text.length > 10000) return 'Use de 1 a 10.000 caracteres no odontograma.';
  const seen = new Set();
  for (const line of text.split('\n')) {
    const [tooth, faces, note, ...extra] = line.split(' | ');
    if (!teeth.has(tooth) || seen.has(tooth))
      return 'Confira o número FDI e mantenha uma linha por dente.';
    seen.add(tooth);
    if (extra.length || !note?.trim() || note.length > 500 || /[|\r\n]/.test(note))
      return 'Descreva o dente ' + tooth + ' em até 500 caracteres, sem barras verticais.';
    const chosen = faces.split(', ');
    if (
      faces !== whole &&
      (new Set(chosen).size !== chosen.length || chosen.some((f) => !surfaces(tooth).includes(f)))
    )
      return 'Confira as faces do dente ' + tooth + '.';
  }
}
function node(tag, text) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  return el;
}
function button(text, action) {
  const item = node('button', text);
  item.type = 'button';
  item.addEventListener('click', action);
  return item;
}
export function odontogram(container, label) {
  const panel = node('fieldset');
  panel.className = 'hl-teeth';
  const output = node('input');
  output.type = 'hidden';
  const editor = node('section'),
    summary = node('p');
  const count = node('small');
  count.setAttribute('role', 'status');
  panel.append(
    node('legend', label + ' *'),
    node(
      'small',
      'Direita do paciente à esquerda do mapa. Selecione um dente para registrar ou editar. Dentes sem marcação não foram descritos neste registro.',
    ),
    output,
  );
  const entries = new Map(),
    buttons = new Map();
  let current;
  function refresh() {
    const lines = [];
    for (const [id, btn] of buttons) {
      const entry = entries.get(id);
      btn.setAttribute('aria-pressed', String(current === id));
      btn.setAttribute('aria-label', 'Dente ' + id + (entry ? ' com registro' : ''));
      btn.classList.toggle('hl-marked', Boolean(entry));
      if (entry)
        lines.push(
          [id, entry.faces.size ? [...entry.faces].join(', ') : whole, entry.note.trim()].join(
            ' | ',
          ),
        );
    }
    output.value = lines.join('\n');
    const message = 'Dentes com registro · ' + lines.length;
    if (count.textContent !== message) count.textContent = message;
    summary.textContent = lines.length ? lines.join('\n') : 'Nenhum dente registrado.';
  }
  function select(id) {
    current = id;
    const item = entries.get(id) ?? { faces: new Set(), note: '' };
    const faces = node('section');
    faces.className = 'hl-faces';
    const title = node('strong', 'Dente ' + id);
    const note = node('input');
    note.type = 'text';
    note.maxLength = 500;
    note.value = item.note;
    const caption = node('label', 'Descrição do dente ' + id);
    caption.append(note);
    const clear = button('Remover do registro', () => {
      entries.delete(id);
      select(id);
      buttons.get(id).focus();
    });
    function change() {
      item.note = note.value;
      if (item.note.trim() || item.faces.size) entries.set(id, item);
      else entries.delete(id);
      clear.disabled = !entries.has(id);
      refresh();
    }
    for (const face of surfaces(id)) {
      const toggle = button(face, () => {
        if (item.faces.has(face)) item.faces.delete(face);
        else item.faces.add(face);
        toggle.setAttribute('aria-pressed', String(item.faces.has(face)));
        change();
      });
      toggle.setAttribute('aria-pressed', String(item.faces.has(face)));
      faces.append(toggle);
    }
    note.addEventListener('input', change);
    clear.disabled = !entries.has(id);
    editor.replaceChildren(
      title,
      node('small', 'Sem face selecionada, a descrição vale para o elemento inteiro.'),
      faces,
      caption,
      clear,
      button('Voltar ao mapa', () => buttons.get(id).focus()),
    );
    refresh();
  }
  for (const [name, left, right] of rows) {
    const row = node('section');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', name);
    row.className = 'hl-arch';
    for (const group of [left, right]) {
      const quadrant = node('span');
      for (const id of group.split(' ')) {
        const btn = button(id, () => {
          select(id);
          editor.querySelector('button').focus();
        });
        buttons.set(id, btn);
        quadrant.append(btn);
      }
      row.append(quadrant);
    }
    panel.append(node('small', name), row);
  }
  panel.append(editor, count, summary);
  container.append(panel);
  refresh();
  return output;
}

// A text match is a reference to a local chart, never a verified structured finding.
const dentalTitles = new Set([
  'Exame odontológico',
  'Plano de tratamento odontológico',
  'Evolução odontológica',
]);
function readChart(record) {
  const { encounter, body } = record;
  let title, chart;
  if (encounter) {
    title = encounter.template;
    chart = encounter.fields?.Odontograma;
  } else {
    const sections = body.replace(/\r\n/g, '\n').split('\n\n');
    title = sections[0];
    if (!dentalTitles.has(title) || !sections[1]?.startsWith('Evento · ')) return;
    const indices = sections.flatMap((section, i) =>
      section.startsWith('Odontograma\n') ? [i] : [],
    );
    if (indices.length !== 1) return;
    const position = indices[0];
    if (
      !['Local do registro\nDentes', 'Local do registro\nDentes e região bucal'].includes(
        sections[position - 1],
      )
    )
      return;
    chart = sections[position].slice('Odontograma\n'.length);
  }
  if (!dentalTitles.has(title) || typeof chart !== 'string' || chartIssue(chart)) return;
  return { title, chart };
}
function recorded(record) {
  return (
    'Gravado em ' +
    new Date(record.createdAt).toLocaleString('pt-BR') +
    ' · ' +
    (record.authorName || 'Autor não informado')
  );
}
function amendmentsOf(id, children) {
  const visited = new Set([id]);
  const pending = [id],
    result = [];
  for (const parent of pending) {
    for (const item of children.get(parent) ?? []) {
      if (visited.has(item.id)) continue;
      visited.add(item.id);
      pending.push(item.id);
      result.push(item);
    }
  }
  return result.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}
export function dentalHistory(container, patientId) {
  const root = node('details');
  root.className = 'hl-tooth-history';
  const toggle = node('summary', 'Histórico por dente');
  const hint = node('p');
  const choose = node('select');
  const label = node('label', 'Dente e quantidade de registros');
  label.append(choose);
  const results = node('section');
  const count = node('small');
  count.setAttribute('role', 'status');
  root.append(toggle, hint, label, count, results);
  container.replaceChildren(root);
  root.hidden = true;
  const seen = new Set(),
    byTooth = new Map(),
    children = new Map();

  function render() {
    if (!root.open) {
      results.replaceChildren();
      return;
    }
    const selected = choose.value;
    const entries = byTooth.get(selected) ?? [];
    count.textContent = entries.length
      ? 'Dente ' +
        selected +
        ' · ' +
        entries.length +
        ' registro(s) por ordem de gravação, mais recentes primeiro.'
      : '';
    results.replaceChildren();
    for (const { record, title, faces, note } of entries) {
      const card = node('section');
      const source = node('details');
      source.append(
        node('summary', 'Ver registro de origem'),
        node('small', 'Registro · ' + record.id),
        node('p', record.body),
      );
      card.append(node('strong', title + ' · ' + faces), node('small', recorded(record)));
      if (record.encounter)
        card.append(
          node(
            'small',
            'Evento em ' + new Date(record.encounter.occurredAt).toLocaleString('pt-BR'),
          ),
        );
      else
        card.append(
          node(
            'small',
            'Identificado no texto. Confira a data e o conteúdo no registro de origem.',
          ),
        );
      card.append(node('p', note), source);
      for (const child of amendmentsOf(record.id, children)) {
        const amendment = node('section');
        amendment.append(
          node('strong', 'Adendo ao registro'),
          node('small', recorded(child)),
          node('p', child.body),
        );
        card.append(amendment);
      }
      results.append(card);
    }
  }
  root.addEventListener('toggle', render);
  choose.addEventListener('change', render);
  return (records, hasMore = false) => {
    for (const record of records) {
      if (
        !patientId ||
        record.patientId !== patientId ||
        seen.has(record.id) ||
        typeof record.body !== 'string'
      )
        continue;
      seen.add(record.id);
      if (record.amendmentOf) {
        if (!children.has(record.amendmentOf)) children.set(record.amendmentOf, []);
        children.get(record.amendmentOf).push(record);
        continue;
      }
      const model = readChart(record);
      if (!model) continue;
      for (const line of model.chart.split('\n')) {
        const [id, faces, note] = line.split(' | ');
        if (!byTooth.has(id)) byTooth.set(id, []);
        byTooth.get(id).push({ record, title: model.title, faces, note });
      }
    }
    root.hidden = !byTooth.size;
    if (root.hidden) return;
    hint.textContent =
      (hasMore
        ? 'Histórico parcial. Carregue registros anteriores para consultar outras datas e adendos. '
        : '') +
      'Inclui apenas odontogramas reconhecidos nos registros carregados, independentemente da busca por texto. Os adendos se referem ao registro inteiro. Confira a origem antes de interpretar a evolução.';
    const previous = choose.value;
    choose.replaceChildren();
    for (const id of teeth) {
      const events = byTooth.get(id);
      if (!events) continue;
      choose.add(new Option(id + ' · ' + events.length, id));
    }
    if (byTooth.has(previous)) choose.value = previous;
    render();
  };
}
