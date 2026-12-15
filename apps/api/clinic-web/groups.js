function node(tag, text, style) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (style) el.className = style;
  return el;
}
function field(parent, key, label, max, type = 'textarea') {
  const box = node('label', label);
  const input = node(type === 'textarea' || type === 'select' ? type : 'input');
  if (input.tagName === 'INPUT') input.type = type;
  if (max) {
    input.maxLength = max;
    input.minLength = 2;
  }
  if (type === 'textarea') input.rows = 3;
  input.required = true;
  input.name = key;
  box.append(input);
  parent.append(box);
  return input;
}
function button(label, click) {
  const el = node('button', label);
  el.type = 'button';
  el.onclick = click;
  return el;
}
function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
export function groupBoard(root, { patients, canWrite, list, save, amendments, amend }) {
  root.classList.add('hl-follow');
  const names = new Map(patients);
  const area = node('section');
  const status = node('p');
  status.setAttribute('role', 'status');
  root.replaceChildren(
    node('h2', 'Meus atendimentos em grupo'),
    node(
      'p',
      'Somente o autor com vínculo atual com todos os participantes pode consultar o registro coletivo. As evoluções individuais ficam nos respectivos prontuários.',
    ),
    status,
    area,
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
        [401, 403, 404].includes(error.status) ||
        ['INVALID_SESSION', 'FORBIDDEN', 'NOT_FOUND'].includes(error.code)
      )
        root.replaceChildren(status);
      status.textContent = error.message || 'Não foi possível consultar ou salvar a sessão.';
    } finally {
      busy = false;
      root.removeAttribute('aria-busy');
    }
  }
  function edit(prior) {
    if (busy) return;
    status.textContent = '';
    const form = node('form');
    form.append(
      node('h3', 'Nova sessão'),
      node(
        'p',
        'Registre apenas os presentes. Não identifique outras pessoas na evolução individual. O conteúdo coletivo permanece separado.',
      ),
    );
    const top = node('div', undefined, 'hl-follow-filters');
    form.append(top);
    const series = field(top, 'series', 'Identificação do grupo', 100, 'text');
    series.value = prior?.series ?? '';
    const held = field(top, 'heldOn', 'Data da sessão', 0, 'date');
    held.max = held.value = today();
    held.min = '0001-01-01';
    const duration = field(top, 'duration', 'Duração em minutos', 0, 'number');
    duration.min = 1;
    duration.max = 720;
    const objective = field(form, 'objective', 'Objetivo do grupo', 1000);
    const intervention = field(form, 'intervention', 'Atividades e evolução coletiva', 4000);
    const plan = field(form, 'plan', 'Encaminhamentos e continuidade do grupo', 2000);
    form.append(
      node('h3', 'Evoluções individuais'),
      node(
        'p',
        'Inclua de 2 a 30 pessoas. Cada prontuário receberá somente a data, a duração e o texto escrito para aquela pessoa.',
      ),
    );
    const bar = node('div', undefined, 'hl-follow-bar');
    const picker = field(bar, 'picker', 'Paciente vinculado', 0, 'select');
    picker.required = false;
    picker.add(new Option('Selecione', ''));
    for (const [id, label] of patients) picker.add(new Option(label, id));
    const notes = new Map();
    const details = node('section');
    const submit = node('button', 'Salvar sessão e evoluções');
    submit.type = 'submit';
    function refresh() {
      submit.disabled = notes.size < 2;
      picker.disabled = notes.size >= 30;
      picker.value = '';
      for (const option of picker.options) option.disabled = notes.has(option.value);
    }
    function add(id) {
      if (!names.has(id) || notes.has(id) || notes.size >= 30) return;
      const entry = node('article');
      const note = field(entry, 'note', 'Evolução individual · ' + names.get(id), 5000);
      note.minLength = 10;
      notes.set(id, note);
      entry.append(
        button('Remover participante', () => {
          if (busy) return;
          notes.delete(id);
          entry.remove();
          refresh();
        }),
      );
      details.append(entry);
      refresh();
    }
    bar.append(
      button('Adicionar participante', () => {
        if (!busy) add(picker.value);
      }),
    );
    form.append(
      bar,
      details,
      submit,
      button('Voltar sem salvar', () => run(history)),
    );

    refresh();
    const requestId = crypto.randomUUID();
    form.onsubmit = (event) => {
      event.preventDefault();
      if (notes.size < 2) return;
      void run(async () => {
        const input = {
          requestId,
          series: series.value.trim(),
          heldOn: held.value,
          duration: Number(duration.value),
          objective: objective.value.trim(),
          intervention: intervention.value.trim(),
          plan: plan.value.trim(),
          participants: [...notes].map(([patientId, note]) => ({
            patientId,
            note: note.value.trim(),
          })),
        };
        for (const el of form.elements) el.disabled = true;
        try {
          await save(input);
        } finally {
          for (const el of form.elements) el.disabled = false;
          refresh();
        }
        if (!root.isConnected) return;
        area.replaceChildren(button('Consultar histórico', () => run(history)));
        status.textContent = 'Sessão registrada com ' + notes.size + ' evoluções individuais.';
        try {
          await history();
        } catch (error) {
          if (
            error.status === 401 ||
            error.status === 403 ||
            ['INVALID_SESSION', 'FORBIDDEN', 'NOT_FOUND'].includes(error.code)
          )
            throw error;
          status.textContent += ' Atualize para consultar o histórico.';
        }
      });
    };
    area.replaceChildren(form);
    series.focus();
  }
  function original(item) {
    const card = node('article');
    card.dataset.series = item.series;
    card.append(
      node(
        'h3',
        item.series +
          ' · ' +
          item.heldOn.split('-').reverse().join('/') +
          ' · ' +
          item.duration +
          ' min',
      ),
      node(
        'small',
        item.author + ' · Registro em ' + new Date(item.createdAt).toLocaleString('pt-BR'),
      ),
      node('p', 'Objetivo · ' + item.objective),
      node('p', 'Evolução coletiva · ' + item.intervention),
      node('p', 'Continuidade · ' + item.plan),
      node('strong', 'Participantes · ' + item.members.length),
    );
    for (const m of item.members)
      card.append(node('p', names.get(m.patientId) ?? 'Paciente vinculado'));
    return card;
  }
  async function timeline(item, draft) {
    const back = button('Voltar às sessões', () => run(history));
    const entries = node('section');
    let cursor;
    const more = button('Adendos anteriores', () => run(() => load(cursor)));
    async function load(before) {
      const page = await amendments(item.id, before);
      for (const entry of page.items) {
        const card = node('article');
        card.append(
          node('h3', 'Adendo ' + entry.version),
          node('small', entry.author + ' · ' + new Date(entry.createdAt).toLocaleString('pt-BR')),
          node('p', 'Motivo · ' + entry.reason),
          node('p', entry.body),
        );
        entries.append(card);
      }
      cursor = page.next;
      more.hidden = !cursor;
      return page.items[0]?.version ?? 0;
    }
    const expectedVersion = await load();
    if (!root.isConnected) return;
    if (!expectedVersion) entries.append(node('p', 'Nenhum adendo registrado.'));
    area.replaceChildren(back, original(item), entries, more);
    if (!canWrite) return;
    const form = node('form');
    form.append(
      node('h3', 'Novo adendo coletivo'),
      node(
        'p',
        'O original, a lista de participantes e os prontuários individuais permanecem iguais. Corrija cada evolução individual no respectivo prontuário.',
      ),
    );
    const reason = field(form, 'reason', 'Motivo do adendo', 500, 'text');
    const body = field(form, 'body', 'Correção ou complemento', 6000);
    body.minLength = 10;
    reason.value = draft?.reason ?? '';
    body.value = draft?.body ?? '';
    const submit = node('button', 'Salvar adendo');
    submit.type = 'submit';
    const refresh = button('Revisar histórico e manter rascunho', () =>
      run(async () => {
        await timeline(item, { reason: reason.value, body: body.value });
        status.textContent = 'Confira os últimos adendos antes de salvar seu rascunho.';
      }),
    );
    form.append(submit, refresh);
    const requestId = crypto.randomUUID();
    form.onsubmit = (event) => {
      event.preventDefault();
      void run(async () => {
        const input = {
          requestId,
          expectedVersion,
          reason: reason.value.trim(),
          body: body.value.trim(),
        };
        for (const el of form.elements) el.disabled = true;
        try {
          await amend(item.id, input);
        } catch (error) {
          for (const el of form.elements) el.disabled = false;
          if (error.status === 409 || error.code === 'CONFLICT') submit.disabled = true;
          throw error;
        }
        if (!root.isConnected) return;
        area.replaceChildren(
          back,
          button('Consultar adendos', () => run(() => timeline(item))),
        );
        status.textContent = 'Adendo registrado.';
        await timeline(item);
      });
    };
    area.append(form);
  }
  async function history() {
    const bar = node('div', undefined, 'hl-follow-bar');
    if (canWrite) bar.append(button('Nova sessão', () => edit()));
    bar.append(button('Atualizar', () => run(history)));
    const filter = field(bar, 'seriesFilter', 'Grupo', 0, 'select');
    filter.add(new Option('Todos', ''));
    const series = new Set();
    const cards = node('section');
    const more = button('Carregar mais', () => run(() => load(cursor)));
    more.hidden = true;
    let cursor;
    area.replaceChildren(bar, cards, more);
    function apply() {
      for (const card of cards.children)
        card.hidden = Boolean(filter.value) && card.dataset.series !== filter.value;
    }
    filter.onchange = apply;
    async function load(before) {
      const page = await list(before);
      if (!root.isConnected) return;
      for (const item of page.items) {
        if (!series.has(item.series)) {
          filter.add(new Option(item.series, item.series));
          series.add(item.series);
        }
        const card = original(item);
        card.append(button('Adendos · ' + item.revision, () => run(() => timeline(item))));
        if (canWrite) card.append(button('Nova sessão deste grupo', () => edit(item)));
        cards.append(card);
      }
      cursor = page.next;
      more.hidden = !cursor;
      if (!before && !page.items.length) cards.append(node('p', 'Nenhuma sessão disponível.'));
      apply();
    }
    await load();
  }
  void run(history);
}
