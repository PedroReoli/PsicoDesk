export function summaryChanges(previous, entry) {
  if (previous.kind !== entry.kind) throw new Error('Listas incompatíveis.');
  const fields =
    entry.kind === 'allergies'
      ? ['substance', 'reaction', 'when', 'severity', 'certainty']
      : ['name', 'regimen', 'use'];
  const key = (item) => JSON.stringify(fields.map((field) => item[field].trim()));
  const available = new Map();
  previous.items.forEach((item, index) => {
    const value = key(item);
    if (!available.has(value)) available.set(value, []);
    available.get(value).push(index);
  });
  const added = [];
  entry.items.forEach((item, index) => {
    if (available.get(key(item))?.shift() === undefined) added.push(index);
  });
  const removed = [...available.values()].flat().sort((a, b) => a - b);
  return {
    added,
    removed,
    unchanged: entry.items.length - added.length,
    statusChanged: previous.status !== entry.status,
  };
}

const titles = { allergies: 'Alergias e intolerâncias', medications: 'Medicamentos em uso' };
const severity = {
  unknown: 'Gravidade desconhecida',
  mild: 'Leve',
  moderate: 'Moderada',
  severe: 'Grave',
};
const certainty = { suspected: 'Suspeita', confirmed: 'Confirmada' };
const usage = { current: 'Uso informado', uncertain: 'Uso a confirmar' };
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function field(parent, name, label, options, value = '', max = 240) {
  const wrap = el('label', label);
  const control = el(options ? 'select' : max > 500 ? 'textarea' : 'input');
  if (options) {
    control.add(new Option('Selecione', ''));
    for (const [id, title] of Object.entries(options)) control.add(new Option(title, id));
  } else control.maxLength = max;
  control.name = name;
  control.value = value;
  control.required = true;
  wrap.append(control);
  parent.append(wrap);
  return control;
}
export function careSummary(root, { patientName, canWrite, read, compare, save }) {
  root.classList.add('hl-follow');
  let blocked = false;
  const grid = el('div', undefined, 'hl-follow-filters');
  root.replaceChildren(
    el('h3', 'Resumo clínico · ' + patientName),
    el(
      'small',
      'Confira também as evoluções. Textos anteriores não entram automaticamente no resumo. Os medicamentos refletem relatos de uso. Esta lista não é uma prescrição.',
    ),
    grid,
  );
  for (const kind of Object.keys(titles)) {
    const allergy = kind === 'allergies';
    const status = {
      unknown: 'Informação desconhecida',
      none: allergy
        ? 'Nenhuma alergia ou intolerância conhecida'
        : 'Sem uso de medicamentos segundo a fonte',
      reported: 'Lista registrada',
    };
    const card = el('article');
    const notice = el('p');
    notice.setAttribute('role', 'status');
    const content = el('section');
    const controls = el('div', undefined, 'hl-follow-bar');
    const panel = el('section');
    card.append(el('strong', titles[kind]), content, controls, panel, notice);
    grid.append(card);
    let busy = false;
    async function run(work) {
      if (busy || blocked) return;
      busy = true;
      card.setAttribute('aria-busy', 'true');
      notice.textContent = '';
      try {
        await work();
      } catch (error) {
        if (
          [401, 403].includes(error.status) ||
          ['INVALID_SESSION', 'FORBIDDEN'].includes(error.code)
        ) {
          blocked = true;
          root.replaceChildren(el('p', 'Acesso encerrado. Reabra o prontuário.'));
        } else notice.textContent = error.message || 'Não foi possível consultar o resumo.';
      } finally {
        busy = false;
        card.removeAttribute('aria-busy');
      }
    }
    function button(label, work) {
      const b = el('button', label);
      b.type = 'button';
      b.addEventListener('click', () => run(work));
      return b;
    }
    function render(target, entry) {
      if (!entry) {
        target.append(el('p', 'Ainda não revisado nesta base.'));
        return;
      }
      target.append(el('strong', status[entry.status]));
      for (const item of entry.items)
        target.append(el('p', describe(item), allergy ? 'hl-late' : undefined));
      target.append(
        el(
          'small',
          'Revisão ' +
            entry.version +
            ' · ' +
            entry.author +
            ' · ' +
            new Date(entry.createdAt).toLocaleString('pt-BR'),
        ),
        el('p', 'Fonte · ' + entry.source),
        el('p', entry.review),
      );
    }
    function describe(item) {
      return (
        allergy
          ? [
              item.substance,
              certainty[item.certainty],
              item.reaction,
              severity[item.severity],
              item.when,
            ]
          : [item.name, item.regimen, usage[item.use]]
      ).join(' · ');
    }
    function showChanges(target, previous, later) {
      const changes = summaryChanges(previous, later);
      target.replaceChildren(
        el(
          'strong',
          'Revisão ' +
            previous.version +
            ' → ' +
            (later.version ? 'revisão ' + later.version : 'rascunho'),
        ),
      );
      if (changes.statusChanged)
        target.append(el('p', status[previous.status] + ' → ' + status[later.status]));
      for (const i of changes.removed)
        target.append(el('p', 'Saiu da lista · ' + describe(previous.items[i])));
      for (const i of changes.added)
        target.append(el('p', 'Entrou na lista · ' + describe(later.items[i])));
      target.append(
        el('p', 'Itens sem alteração · ' + changes.unchanged),
        el(
          'small',
          'Cada edição aparece como saída e entrada. A comparação considera apenas itens e situação da lista.' +
            (allergy ? '' : ' Uma saída não confirma suspensão do uso.'),
        ),
      );
    }
    async function history(later) {
      const entry = compare
        ? (await compare(kind, later.id)).previous
        : (await read(kind, later.previousId)).entry;
      if (
        !entry ||
        entry.id !== later.previousId ||
        entry.kind !== kind ||
        entry.version + 1 !== later.version
      )
        throw new Error('Histórico inconsistente. Atualize o resumo.');
      showChanges(panel, entry, later);
      panel.append(el('strong', 'Versão anterior · fora de vigência'));
      render(panel, entry);
      controls.hidden = true;
      if (entry.previousId) panel.append(button('Ver revisão anterior', () => history(entry)));
      panel.append(button('Fechar histórico', load));
    }
    function edit(current) {
      const requestId = crypto.randomUUID();
      const form = el('form');
      controls.hidden = true;
      form.append(
        el('strong', 'Revisar · ' + titles[kind]),
        el(
          'p',
          'Confira a lista completa. Indique a fonte e justifique alterações ou retiradas. Se um detalhe for desconhecido, registre isso no campo.',
        ),
      );
      const state = field(form, 'status', 'Situação', status, current?.status);
      const rows = el('section');
      const preview = el('section');
      preview.setAttribute('aria-live', 'polite');
      const invalidate = () => preview.replaceChildren();
      form.addEventListener('input', invalidate, true);
      form.addEventListener('change', invalidate, true);
      function append(item = {}) {
        invalidate();
        if (rows.children.length >= 60) {
          notice.textContent = 'Limite de 60 itens por lista.';
          return;
        }
        const row = el('article');
        if (allergy) {
          field(row, 'substance', 'Substância ou produto', null, item.substance);
          field(row, 'reaction', 'Reação relatada', null, item.reaction);
          field(row, 'when', 'Quando ocorreu', null, item.when);
          field(row, 'severity', 'Gravidade relatada', severity, item.severity);
          field(row, 'certainty', 'Verificação', certainty, item.certainty);
        } else {
          field(row, 'name', 'Nome do medicamento', null, item.name);
          field(
            row,
            'regimen',
            'Concentração, forma, dose, via, frequência e duração informadas',
            null,
            item.regimen,
            500,
          );
          field(row, 'use', 'Situação do uso', usage, item.use);
        }
        row.append(
          button('Retirar desta revisão', () => {
            row.remove();
            invalidate();
          }),
        );
        rows.append(row);
      }
      for (const item of current?.items ?? []) append(item);
      const add = button(
        allergy ? 'Adicionar alergia ou intolerância' : 'Adicionar medicamento',
        () => append(),
      );
      function update() {
        const reported = state.value === 'reported';
        if (!reported && rows.children.length) {
          state.value = 'reported';
          notice.textContent =
            'Retire os itens individualmente antes de mudar a situação da lista.';
          return;
        }
        rows.hidden = add.hidden = !reported;
        if (reported && !rows.children.length) append();
      }
      state.addEventListener('change', update);
      form.append(rows, add);
      update();
      const source = field(form, 'source', 'Fonte desta revisão', null);
      const review = field(
        form,
        'review',
        'Conferência, divergências e motivo das alterações',
        null,
        '',
        1500,
      );
      source.minLength = review.minLength = 2;
      function draftItems() {
        const items = Array.from(rows.children, (row) =>
          Object.fromEntries(
            Array.from(row.querySelectorAll('[name]'), (node) => [node.name, node.value]),
          ),
        );
        if (state.value === 'reported' && !items.length) {
          notice.textContent = 'Adicione um item ou altere a situação.';
          return null;
        }
        return items;
      }
      if (current)
        form.append(
          button('Conferir alterações', () => {
            if (!form.reportValidity()) return;
            const items = draftItems();
            if (items) showChanges(preview, current, { kind, items, status: state.value });
          }),
          preview,
        );
      const submit = el('button', 'Salvar revisão');
      submit.type = 'submit';
      form.append(submit, button('Descartar e recarregar', load));
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        void run(async () => {
          const items = draftItems();
          if (!items) return;
          await save({
            requestId,
            previousId: current?.id ?? null,
            kind,
            status: state.value,
            items,
            source: source.value,
            review: review.value,
          });
          await load();
        });
      });
      panel.replaceChildren(form);
      state.focus();
    }
    async function load() {
      controls.hidden = false;
      controls.replaceChildren(button('Atualizar', load));
      panel.replaceChildren();
      content.replaceChildren(el('p', 'Consultando resumo…'));
      let response;
      try {
        response = await read(kind);
      } catch (error) {
        content.replaceChildren(el('p', 'Resumo indisponível.'));
        throw error;
      }
      if (!response || !Object.hasOwn(response, 'entry')) {
        content.replaceChildren(el('p', 'Resumo indisponível.'));
        throw new Error('Resposta incompleta. Atualize a consulta.');
      }
      const { entry } = response;
      content.replaceChildren();
      render(content, entry);
      if (canWrite) controls.append(button('Revisar', () => edit(entry)));
      if (entry?.previousId) controls.append(button('Histórico', () => history(entry)));
    }
    void run(load);
  }
}
