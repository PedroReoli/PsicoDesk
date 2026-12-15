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

const purposes = {
  care: 'Atendimento ou procedimento',
  telehealth: 'Telessaúde',
  sharing: 'Compartilhamento',
  diagnosis: 'Diagnóstico e CID em relatório médico',
  recording: 'Gravação',
  research: 'Pesquisa',
  other: 'Outra finalidade',
};
function field(form, name, label, options) {
  const box = el('label', label);
  const input = el(typeof options === 'object' ? 'select' : 'input');
  if (typeof options === 'object') {
    for (const [value, title] of Object.entries(options)) input.add(new Option(title, value));
  } else if (options === 'date') input.type = 'date';
  else {
    input.minLength = 2;
    input.maxLength = options;
  }
  input.name = name;
  input.required = true;
  box.append(input);
  form.append(box);
  return input;
}
export function consentBoard(root, { patientName, canWrite, list, save }) {
  root.classList.add('hl-follow');
  const header = el('div');
  header.className = 'hl-follow-bar';
  const content = el('section');
  const status = el('p');
  status.setAttribute('role', 'status');
  root.replaceChildren(
    el('h2', 'Consentimentos · ' + patientName),
    el(
      'p',
      'Confira o termo e a representação antes de agir. Cada decisão vale para o escopo indicado. Ausência de registro não significa autorização.',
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
        root.replaceChildren(status);
      }
      status.textContent = error.message || 'Falha ao consultar os consentimentos.';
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
  function person(item) {
    const party = item.representative
      ? item.representative.name + ' · ' + item.representative.authority
      : 'Paciente';
    return el(
      'p',
      dateLabel(item.decidedOn) +
        ' · ' +
        party +
        ' · ' +
        item.evidence +
        (item.importReference
          ? '\nImportado do desktop · Autoria na origem · '
          : '\nRegistrado por ') +
        item.author +
        ' em ' +
        new Date(item.createdAt).toLocaleString('pt-BR') +
        (item.importReference ? '\nReferência · ' + item.importReference : ''),
    );
  }
  function editor(prior) {
    header.hidden = true;
    const form = el('form');
    form.append(el('h3', prior ? 'Revogar autorização' : 'Registrar decisão'));
    if (prior)
      form.append(
        el('p', purposes[prior.purpose] + ' · ' + prior.scope + ' · ' + prior.recipient),
        person(prior),
      );
    const fields = el('div');
    fields.className = 'hl-follow-filters';
    form.append(fields);
    const action = prior
      ? null
      : field(fields, 'action', 'Decisão', {
          '': 'Selecione',
          grant: 'Concessão',
          decline: 'Recusa',
        });
    const purpose = prior
      ? null
      : field(fields, 'purpose', 'Finalidade', { '': 'Selecione', ...purposes });
    const scope = prior ? null : field(fields, 'scope', 'Escopo específico', 1000);
    const recipient = prior
      ? null
      : field(
          fields,
          'recipient',
          'Destinatário, obrigatório para compartilhamento ou diagnóstico',
          200,
        );
    const party = field(fields, 'party', 'Quem decidiu', {
      '': 'Selecione',
      patient: 'Paciente',
      guardian: 'Representante legal',
    });
    const name = field(fields, 'name', 'Nome do representante', 160);
    const authority = field(fields, 'authority', 'Vínculo e fundamento da representação', 200);
    const evidence = field(fields, 'evidence', 'Referência ao termo ou comprovante', 500);
    const date = field(fields, 'decidedOn', 'Data da decisão', 'date');
    date.max = today();
    date.min = prior?.decidedOn || '0001-01-01';
    date.value = today();
    const expires = prior ? null : field(fields, 'expiresOn', 'Validade até, se aplicável', 'date');
    function toggle() {
      for (const input of [name, authority]) {
        input.disabled = input.parentElement.hidden = party.value !== 'guardian';
      }
      if (!prior) {
        recipient.required = ['sharing', 'diagnosis'].includes(purpose.value);
        scope.maxLength = purpose.value === 'diagnosis' ? 500 : 1000;
        recipient.maxLength = purpose.value === 'diagnosis' ? 180 : 200;
        scope.parentElement.firstChild.textContent =
          purpose.value === 'diagnosis'
            ? 'Finalidade exata do relatório autorizado, sem inserir o diagnóstico'
            : 'Escopo específico';
        expires.disabled = expires.parentElement.hidden = action.value !== 'grant';
        expires.required = false;
        expires.min = date.value;
      }
    }
    fields.onchange = toggle;
    toggle();
    const submit = el('button', prior ? 'Confirmar revogação' : 'Salvar decisão');
    submit.type = 'submit';
    form.append(submit, button('Cancelar', refresh));
    content.replaceChildren(form);
    let requestId = crypto.randomUUID();
    form.oninput = () => {
      requestId = crypto.randomUUID();
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      void run(async () => {
        const payload = {
          requestId,
          decidedOn: date.value,
          evidence: evidence.value.trim(),
          representative: name.disabled
            ? null
            : { name: name.value.trim(), authority: authority.value.trim() },
          ...(prior
            ? { action: 'revoke', revokes: prior.id }
            : {
                action: action.value,
                purpose: purpose.value,
                scope: scope.value.trim(),
                recipient: recipient.value.trim(),
                expiresOn: expires.disabled ? null : expires.value || null,
              }),
        };
        submit.disabled = true;
        try {
          await save(payload);
        } finally {
          submit.disabled = false;
        }
        await refresh();
        status.textContent = 'Decisão registrada.';
      });
    };
  }
  async function refresh() {
    content.replaceChildren();
    header.hidden = false;
    header.replaceChildren(button('Atualizar', refresh));
    const events = [];
    let cursor;
    do {
      const page = await list(cursor);
      if (!root.isConnected) return;
      events.push(...page.items);
      cursor = page.next;
    } while (cursor);
    if (canWrite) header.prepend(button('Registrar decisão', () => editor(null)));
    const revoked = new Map(events.filter((e) => e.action === 'revoke').map((e) => [e.revokes, e]));
    if (!events.length) content.append(el('p', 'Nenhuma decisão registrada.'));
    for (const item of events) {
      if (item.action === 'revoke') continue;
      const cancel = revoked.get(item.id);
      const state = cancel
        ? 'Revogada'
        : item.action === 'decline'
          ? 'Recusada'
          : item.expiresOn && item.expiresOn < today()
            ? 'Expirada'
            : 'Concessão registrada';
      const card = el('article');
      card.append(el('h3', purposes[item.purpose] + ' · ' + state), el('p', item.scope));
      if (item.recipient) card.append(el('p', 'Destinatário · ' + item.recipient));
      if (item.expiresOn) card.append(el('p', 'Validade até ' + dateLabel(item.expiresOn)));
      card.append(person(item));
      if (cancel) card.append(el('strong', 'Revogação'), person(cancel));
      else if (canWrite && item.action === 'grant')
        card.append(button('Registrar revogação', () => editor(item)));
      content.append(card);
    }
  }
  void run(refresh);
}
