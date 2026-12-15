import { reportModels, psychologicalReport, medicalReportTitle, diagnosisGrant } from './care.js';

function node(tag, text) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
}
const planTitle = 'Plano alimentar';
const planFields = [
  ['energy', 'Valor energético total e unidade', 120],
  ['consistency', 'Via e consistência', 180],
  ['macros', 'Macronutrientes e quantidades', 1000],
  ['micros', 'Micronutrientes relevantes e quantidades', 1000],
  ['distribution', 'Fracionamento ao longo do dia', 500],
];
const mealFields = [
  ['name', 'Refeição', 100],
  ['schedule', 'Horário ou intervalo', 100],
  ['portions', 'Alimentos, porções, volumes e gramaturas', 1500],
  ['alternatives', 'Substituições e quantidades (opcional)', 1000],
];
function planSheet(page, plan) {
  page.append(
    node(
      'p',
      'Data e hora do plano · ' + plan.date.split('-').reverse().join('/') + ' às ' + plan.time,
    ),
  );
  for (const [key, label] of planFields) page.append(node('section', label + ' · ' + plan[key]));
  for (const meal of plan.meals) {
    const block = node('section');
    block.className = 'hl-meal';
    block.append(node('h3', meal.name + ' · ' + meal.schedule), node('p', meal.portions));
    if (meal.alternatives) block.append(node('p', 'Substituições · ' + meal.alternatives));
    page.append(block);
  }
  page.append(node('h3', 'Orientações e acompanhamento'));
}
const labels = { draft: 'Minuta', review: 'Revisada', deliver: 'Entrega registrada' };
const timestamp = (value) => new Date(value).toLocaleString('pt-BR');
function sheet(row) {
  const page = node('article');
  page.className = 'hl-sheet';
  const { draft } = row;
  page.append(
    node('small', 'MINUTA SEM ASSINATURA · VERSÃO ' + row.version),
    node('h2', draft.title),
  );
  for (const [label, value] of [
    ['Pessoa atendida', row.patient],
    ['Nascimento', row.birthDate?.split('-').reverse().join('/')],
    ['Solicitante', draft.requester],
    ['Destinatário', draft.recipient],
    ['Finalidade', draft.purpose],
  ]) {
    if (value) page.append(node('p', label + ' · ' + value));
  }
  if (draft.nutrition) planSheet(page, draft.nutrition);
  const medical = draft.medical;
  if (medical) {
    if (medical.cpf) page.append(node('p', 'CPF · ' + medical.cpf));
    page.append(
      node('p', 'Acompanhamento desde ' + medical.startedOn.split('-').reverse().join('/')),
      node('h3', 'Evolução, remissão e recidivas'),
    );
  }
  page.append(node('section', draft.body));
  if (medical) {
    page.append(node('h3', 'Terapêutica empregada ou indicada'), node('section', medical.therapy));
    if (medical.diagnosis) page.append(node('p', 'Diagnóstico · ' + medical.diagnosis.text));
    page.append(node('h3', 'Prognóstico'), node('section', medical.prognosis));
    if (medical.rqe) page.append(node('p', 'RQE · ' + medical.rqe));
    page.append(
      node('p', 'Contato profissional · ' + medical.contact),
      node('p', 'Endereço profissional · ' + medical.address),
    );
  }
  if (draft.validity) page.append(node('p', 'Validade do conteúdo · ' + draft.validity));
  page.append(
    node('p', draft.place + ' · ' + timestamp(row.createdAt)),
    node('strong', row.author),
    node('small', 'Healthly · ' + row.id),
  );
  return page;
}

function printSheet(row) {
  const page = sheet(row);
  page.classList.add('hl-print');
  document.body.append(page);
  document.body.classList.add('hl-printing');
  try {
    if (getComputedStyle(page).getPropertyValue('--hl-isolated').trim() !== 'ready')
      throw new Error('A impressão protegida não está disponível.');
    window.print();
  } finally {
    document.body.classList.remove('hl-printing');
    page.remove();
  }
}

export function reportWorkspace(root, { discipline, canWrite, list, save, print, consents, sign }) {
  const templates = reportModels(discipline);
  root.classList.add('hl-reports');
  const toolbar = node('div'),
    editor = node('section'),
    status = node('p'),
    history = node('section');
  status.setAttribute('role', 'status');
  root.replaceChildren(
    node('h2', 'Meus relatórios clínicos'),
    node(
      'p',
      sign
        ? 'Área do autor. Confira o destinatário, a finalidade e o sigilo. Assine no seu dispositivo e confira a assinatura antes de liberar ao paciente.'
        : 'Área do autor. Confira a identificação, a finalidade e o sigilo antes da revisão. A assinatura e a entrega são externas ao Healthly.',
    ),
    toolbar,
    editor,
    status,
    history,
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
        ['FORBIDDEN', 'INVALID_SESSION', 'NOT_FOUND'].includes(error.code)
      )
        root.replaceChildren(status);
      status.textContent = error.message || 'Não foi possível concluir a operação.';
    } finally {
      busy = false;
      root.removeAttribute('aria-busy');
    }
  }
  function button(text, work) {
    const b = node('button', text);
    b.type = 'button';
    b.addEventListener('click', () => run(work));
    return b;
  }
  function form(title, submit, handler) {
    const panel = node('form');
    panel.append(node('h3', title));
    const requestId = crypto.randomUUID();
    panel.addEventListener('submit', (event) => {
      event.preventDefault();
      void run(async () => {
        await save({ ...handler(Object.fromEntries(new FormData(panel))), requestId });
        editor.replaceChildren();
        history.hidden = false;
        toolbar.hidden = false;
        await load();
      });
    });
    const actions = node('div');
    const send = node('button', submit);
    send.type = 'submit';
    actions.append(
      send,
      button('Cancelar', () => {
        editor.replaceChildren();
        history.hidden = false;
        toolbar.hidden = false;
      }),
    );
    toolbar.hidden = history.hidden = true;
    editor.replaceChildren(panel);
    panel.append(actions);
    return panel;
  }
  function field(panel, key, label, value = '', type = 'text', max = 180, options = []) {
    const wrap = node('label', label);
    const input = node(['textarea', 'select'].includes(type) ? type : 'input');
    if (input.tagName === 'INPUT') input.type = type;
    if (type === 'select') for (const option of options) input.add(new Option(option));
    if (type === 'textarea') input.rows = key === 'body' ? 12 : 4;
    if (type === 'datetime-local') input.step = 1;
    input.name = key;
    input.required = type !== 'datetime-local';
    if (type === 'text' || type === 'textarea') input.maxLength = max;
    if (type !== 'checkbox') input.value = value;
    wrap.append(input);
    panel.lastChild.before(wrap);
    return input;
  }
  function planEditor(data = {}) {
    const box = node('fieldset');
    box.className = 'hl-plan';
    box.append(
      node('legend', 'Plano alimentar'),
      node(
        'p',
        'Confira o CRN com região e número, as alergias, intolerâncias e restrições no prontuário. Preencha os valores com as respectivas unidades. O sistema não calcula porções nem verifica contraindicações.',
      ),
    );
    function control(parent, key, label, type, max, value) {
      const wrap = node('label', label);
      const input = node(type === 'textarea' ? 'textarea' : 'input');
      if (type !== 'textarea') input.type = type;
      if (max) {
        input.maxLength = max;
        input.minLength = 2;
      }
      input.required = key !== 'alternatives';
      if (!input.required) input.minLength = 0;
      input.dataset.plan = key;
      input.value = value ?? '';
      wrap.append(input);
      parent.append(wrap);
      return input;
    }
    const date = control(box, 'date', 'Data do plano', 'date', 0, data.date);
    date.min = '0001-01-01';
    const time = control(box, 'time', 'Hora local do plano', 'time', 0, data.time);
    function fields(parent, spec, source) {
      const controls = spec.map(([key, label, max]) => [
        key,
        control(parent, key, label, max > 180 ? 'textarea' : 'text', max, source[key]),
      ]);
      return () => Object.fromEntries(controls.map(([key, el]) => [key, el.value.trim()]));
    }
    const read = fields(box, planFields, data);
    const meals = new Map();
    const list = node('section');
    const add = button('Adicionar refeição', () => appendMeal());
    box.append(list, add);
    function refresh() {
      add.disabled = meals.size >= 16;
      let index = 0;
      for (const row of meals.keys()) {
        row.querySelector('legend').textContent = 'Refeição ' + ++index;
        row.querySelector('button').disabled = meals.size === 1;
      }
    }
    function appendMeal(item = {}) {
      if (meals.size >= 16) return;
      const row = node('fieldset');
      row.append(node('legend'));
      meals.set(row, fields(row, mealFields, item));
      row.append(
        button('Remover refeição', () => {
          if (meals.size <= 1) return;
          meals.delete(row);
          row.remove();
          refresh();
        }),
      );
      list.append(row);
      refresh();
    }
    for (const meal of data.meals ?? [{}]) appendMeal(meal);
    return {
      box,
      read: () => ({
        date: date.value,
        time: time.value,
        ...read(),
        meals: [...meals.values()].map((get) => get()),
      }),
    };
  }
  function medicalEditor(panel, data = {}) {
    const box = node('fieldset');
    box.className = 'hl-plan';
    box.append(
      node('legend', 'Dados do relatório médico'),
      node(
        'p',
        'Use CRM-UF número no perfil. Confira a identificação e a autorização antes da emissão. Não inclua diagnóstico ou CID nos campos livres. A verificação de autorização cobre somente o campo específico.',
      ),
    );
    const end = node('div');
    box.append(end);
    const cpf = field(
      box,
      'cpf',
      'CPF da pessoa atendida, se houver (11 dígitos)',
      data.cpf ?? '',
      'text',
      11,
    );
    cpf.pattern = '[0-9]{11}';
    cpf.required = false;
    field(box, 'rqe', 'RQE, se houver', data.rqe ?? '', 'text', 80).required = false;
    field(
      box,
      'identityChecked',
      'Conferi os documentos oficiais, os dados de identificação e a representação aplicável.',
      '',
      'checkbox',
    );
    field(box, 'contact', 'Telefone ou e-mail profissional', data.contact);
    field(box, 'address', 'Endereço profissional', data.address, 'text', 300);
    field(box, 'startedOn', 'Início do acompanhamento', data.startedOn, 'date');
    field(box, 'therapy', 'Terapêutica empregada ou indicada', data.therapy, 'textarea', 4000);
    field(box, 'prognosis', 'Prognóstico', data.prognosis, 'textarea', 2000);
    const include = field(
      box,
      'includeDiagnosis',
      'Incluir diagnóstico ou CID com autorização expressa',
      '',
      'checkbox',
    );
    include.required = false;
    if (data.diagnosis)
      end.before(
        node(
          'p',
          'A versão anterior continha diagnóstico. Confira novamente a autorização para incluí-lo nesta versão.',
        ),
      );
    const details = node('fieldset');
    details.append(node('legend', 'Autorização específica'), node('div'));
    end.before(details);
    const evidence = node('p');
    evidence.setAttribute('role', 'status');
    let grant;
    const recipient = panel.elements.namedItem('recipient');
    const purpose = panel.elements.namedItem('purpose');
    const confirmed = field(
      details,
      'diagnosisConfirmed',
      'Conferi o termo de autorização expressa para este conteúdo, destinatário e finalidade.',
      '',
      'checkbox',
    );
    const text = field(details, 'diagnosisText', 'Diagnóstico e CID autorizados', '', 'text', 500);
    function reset() {
      grant = undefined;
      confirmed.checked = false;
      evidence.textContent =
        'Em Consentimentos, registre a decisão específica com o destinatário e a finalidade exatos do relatório.';
    }
    const lookup = button('Consultar autorização', async () => {
      reset();
      const decisions = [];
      let cursor;
      do {
        const page = await consents(cursor);
        if (!root.isConnected) return;
        decisions.push(...page.items);
        cursor = page.next;
      } while (cursor);
      grant = diagnosisGrant(decisions, recipient.value.trim(), purpose.value.trim());
      evidence.textContent = grant
        ? 'Concessão de ' + grant.decidedOn.split('-').reverse().join('/') + ' · ' + grant.evidence
        : 'Nenhuma autorização vigente para este destinatário e finalidade.';
    });
    details.firstChild.after(lookup, evidence);
    for (const el of [recipient, purpose]) el.addEventListener('input', reset);
    include.onchange = () => {
      details.hidden = details.disabled = !include.checked;
      reset();
    };
    include.onchange();
    return {
      box,
      read(values) {
        const {
          cpf,
          rqe,
          contact,
          address,
          startedOn,
          therapy,
          prognosis,
          identityChecked,
          includeDiagnosis,
          diagnosisConfirmed,
          diagnosisText,
          ...draft
        } = values;
        if (
          includeDiagnosis &&
          (!grant ||
            !diagnosisConfirmed ||
            grant.scope !== purpose.value.trim() ||
            grant.recipient !== recipient.value.trim())
        )
          throw new Error(
            'Consulte e confira a autorização específica antes de incluir o diagnóstico.',
          );
        return {
          ...draft,
          medical: {
            cpf: cpf.trim() || null,
            rqe: rqe.trim() || null,
            contact,
            address,
            startedOn,
            therapy,
            prognosis,
            identityChecked: Boolean(identityChecked),
            diagnosis: includeDiagnosis
              ? { consentId: grant.id, text: diagnosisText, confirmed: true }
              : null,
          },
        };
      },
    };
  }
  function draft(row, initialTitle) {
    const data = row?.draft ?? {};
    const panel = form(row ? 'Nova versão' : 'Preparar relatório', 'Salvar minuta', (values) => ({
      action: 'draft',
      previousId: row?.id,
      draft:
        values.title === medicalReportTitle
          ? medical.read(values)
          : values.title === planTitle
            ? { ...values, nutrition: plan.read() }
            : values,
    }));
    const select = field(
      panel,
      'title',
      'Modelo',
      data.title ?? initialTitle ?? 'Relatório de acompanhamento',
      'select',
      100,
      templates.map((item) => item.title),
    );
    field(panel, 'requester', 'Solicitante', data.requester);
    field(panel, 'recipient', 'Destinatário previsto', data.recipient);
    field(panel, 'purpose', 'Finalidade e limites de uso', data.purpose, 'text', 500);
    field(panel, 'place', 'Local de emissão', data.place, 'text', 160);
    const guide = node('p');
    panel.lastChild.before(guide);
    const body = field(panel, 'body', 'Texto clínico para revisão', data.body, 'textarea', 30000);
    body.minLength = 20;
    const medical = templates.some((t) => t.title === medicalReportTitle)
      ? medicalEditor(panel, data.medical)
      : null;
    if (medical) body.parentElement.before(medical.box);
    const plan = discipline === 'Nutrição' ? planEditor(data.nutrition) : null;
    if (plan) body.parentElement.before(plan.box);
    const validity =
      discipline === 'Psicologia'
        ? field(
            panel,
            'validity',
            'Validade do conteúdo para a finalidade indicada',
            data.validity,
            'text',
            500,
          )
        : null;
    const validityDrafts = new Map();
    const texts = new Map();
    let active = data.title ?? select.value;
    function help() {
      if (validity) {
        validityDrafts.set(active, validity.value);
        validity.value = validityDrafts.get(select.value) ?? '';
        validity.parentElement.hidden = validity.disabled = !psychologicalReport(select.value);
      }
      texts.set(active, body.value);
      active = select.value;
      body.value = texts.get(active) ?? '';
      const isPlan = active === planTitle;
      const isMedical = active === medicalReportTitle;
      if (medical) medical.box.hidden = medical.box.disabled = !isMedical;
      if (plan) plan.box.hidden = plan.box.disabled = !isPlan;
      body.parentElement.firstChild.textContent = isMedical
        ? 'Evolução, remissão e recidivas'
        : isPlan
          ? 'Orientações, restrições, hidratação e acompanhamento'
          : 'Texto clínico para revisão';
      if (isPlan) {
        guide.textContent =
          'Prepare a via para o destinatário. Registre a avaliação e a conduta também no prontuário.';
        return;
      }
      guide.textContent =
        'Confira se o texto contempla ' +
        (templates.find((t) => t.title === select.value)?.fields.join(', ') ||
          'os requisitos da área') +
        '.';
    }
    select.addEventListener('change', help);
    help();

    select.focus();
  }
  function review(row) {
    const panel = form('Revisão da versão ' + row.version, 'Confirmar revisão', (values) => ({
      action: 'review',
      previousId: row.id,
      confirmed: Boolean(values.confirmed),
    }));
    panel.lastChild.before(sheet(row));
    field(
      panel,
      'confirmed',
      'Conferi pessoa, destinatário, conteúdo, finalidade e autorização aplicável.',
      '',
      'checkbox',
    );
  }
  function deliver(row) {
    let submittedAt;
    const needsInterview = psychologicalReport(row.draft.title);
    const panel = form(
      'Registrar entrega externa · versão ' + row.version,
      'Registrar entrega',
      (values) => {
        const { confirmed, interviewStatus, occurredAt, participants, reason, ...delivery } =
          values;
        if (needsInterview) {
          delivery.interview =
            interviewStatus === 'Realizada'
              ? { status: 'held', occurredAt: new Date(occurredAt).toISOString(), participants }
              : { status: 'prevented', reason };
        }
        delivery.deliveredAt = delivery.deliveredAt
          ? new Date(delivery.deliveredAt).toISOString()
          : (submittedAt ??= new Date().toISOString());
        if (
          delivery.interview?.status === 'held' &&
          Date.parse(delivery.interview.occurredAt) > Date.parse(delivery.deliveredAt)
        )
          throw new Error('Confira a data da entrevista e a data da entrega.');
        return { action: 'deliver', previousId: row.id, confirmed: Boolean(confirmed), delivery };
      },
    );
    panel.lastChild.before(
      node(
        'p',
        row.draft.title + ' · ' + row.patient + ' · Destinatário previsto · ' + row.draft.recipient,
      ),
    );
    field(panel, 'receivedBy', 'Nome de quem recebeu');
    field(panel, 'authority', 'Identificação conferida, vínculo e autorização', '', 'text', 500);
    field(panel, 'channel', 'Meio', 'Presencial', 'select', 100, [
      'Presencial',
      'Canal eletrônico seguro',
      'Outro meio autorizado',
    ]);
    field(
      panel,
      'deliveredAt',
      'Data e hora da entrega (em branco para agora)',
      '',
      'datetime-local',
    );
    field(panel, 'reference', 'Referência da via assinada e do comprovante', '', 'text', 500);
    if (needsInterview) {
      panel.lastChild.before(
        node(
          'p',
          'A entrevista e a justificativa ficam no histórico privado da entrega. Registre no prontuário somente o necessário para o cuidado.',
        ),
      );
      const status = field(panel, 'interviewStatus', 'Entrevista devolutiva', '', 'select', 100, [
        'Realizada',
        'Impossibilitada',
      ]);
      status.add(new Option('Selecione', ''), 0);
      status.value = '';
      const when = field(panel, 'occurredAt', 'Data e hora da entrevista', '', 'datetime-local');
      when.required = true;
      const participants = field(
        panel,
        'participants',
        'Participantes e vínculos',
        '',
        'text',
        300,
      );
      const reason = field(
        panel,
        'reason',
        'Razões da impossibilidade e providências',
        '',
        'textarea',
        2000,
      );
      reason.minLength = 10;
      function update() {
        for (const input of [when, participants])
          input.parentElement.hidden = input.disabled = status.value !== 'Realizada';
        reason.parentElement.hidden = reason.disabled = status.value !== 'Impossibilitada';
      }
      status.addEventListener('change', update);
      update();
    }
    field(panel, 'feedback', 'Devolutiva, orientações ou justificativa', '', 'textarea', 2000);
    field(
      panel,
      'confirmed',
      'Confirmo que a via assinada desta versão foi entregue ao destinatário autorizado.',
      '',
      'checkbox',
    );
  }
  async function load(before) {
    const { items, next } = await list(before);
    if (!before) history.replaceChildren();
    history.querySelector('.hl-more')?.remove();
    if (!before && !items.length)
      history.append(node('p', 'Nenhum relatório seu para esta pessoa.'));
    for (const row of items) {
      const card = node('article');
      const summary = node('details');
      summary.append(
        node(
          'summary',
          row.draft.title +
            ' · versão ' +
            row.version +
            ' · ' +
            labels[row.action] +
            (row.superseded ? ' · Histórico' : ''),
        ),
        sheet(row),
      );
      card.append(summary, node('small', timestamp(row.createdAt) + ' · ' + row.author));
      if (row.previousId) card.append(node('small', 'Registro anterior · ' + row.previousId));
      if (row.delivery) {
        const d = row.delivery;
        if (d.interview) {
          const i = d.interview;
          card.append(
            node(
              'p',
              i.status === 'held'
                ? 'Entrevista realizada · ' + timestamp(i.occurredAt) + ' · ' + i.participants
                : 'Entrevista impossibilitada · ' + i.reason,
            ),
          );
        }
        card.append(
          node(
            'p',
            [
              timestamp(d.deliveredAt),
              d.receivedBy,
              d.channel,
              d.authority,
              d.reference,
              d.feedback,
            ].join(' · '),
          ),
        );
      }
      if (!row.superseded && canWrite && row.action !== 'deliver') {
        const actions = node('div');
        if (row.draft.title === medicalReportTitle && !row.draft.medical) {
          card.append(
            node('p', 'Crie uma nova versão com os campos médicos antes de revisar ou imprimir.'),
          );
          if (row.action === 'review')
            actions.append(button('Registrar entrega', () => deliver(row)));
        } else if (psychologicalReport(row.draft.title) && !row.draft.validity) {
          card.append(
            node(
              'p',
              'Versão anterior ao campo de validade. Crie uma nova versão para revisar ou imprimir.',
            ),
          );
          if (row.action === 'review')
            actions.append(button('Registrar entrega', () => deliver(row)));
        } else if (row.action === 'draft') actions.append(button('Revisar', () => review(row)));
        else
          actions.append(
            button('Imprimir minuta', async () => {
              const current = await print(row.id);
              if (root.isConnected) printSheet(current);
            }),
            button('Registrar entrega', () => deliver(row)),
          );
        if (sign && row.action === 'review') {
          const file = node('input');
          file.type = 'file';
          file.accept = '.p7s';
          file.setAttribute('aria-label', 'Assinatura destacada CMS');
          const note = node(
            'p',
            'Baixe o original, confira todos os campos e assine no seu dispositivo. Selecione o .p7s para liberar ao paciente.',
          );
          actions.append(
            note,
            button('Baixar original para assinatura', async () => {
              const result = await sign(row.id, { action: 'prepare' });
              const a = node('a');
              a.download = 'relatorio.json';
              a.href = URL.createObjectURL(
                new Blob([result.document], { type: 'application/json' }),
              );
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 10000);
              note.textContent = 'Confira o SHA-256 · ' + result.sha256;
            }),
            file,
            button('Conferir assinatura e liberar', async () => {
              const f = file.files[0];
              if (!f || f.size > 72000) throw Error('Selecione uma assinatura .p7s de até 72 KB.');
              if (
                !confirm(
                  'Confirmo que o paciente é o destinatário autorizado deste documento e autorizo o acesso no portal.',
                )
              )
                return;
              const bytes = new Uint8Array(await f.arrayBuffer());
              let raw = '';
              for (const b of bytes) raw += String.fromCharCode(b);
              await sign(row.id, {
                action: 'publish',
                signature: btoa(raw),
                confirmRecipient: true,
              });
              note.textContent = 'Assinatura conferida. Documento liberado no portal.';
              file.value = '';
            }),
            button('Retirar do portal', async () => {
              if (confirm('Retirar o acesso a esta versão?')) {
                await sign(row.id, { action: 'withdraw' });
                note.textContent = 'Acesso retirado.';
              }
            }),
          );
        }
        actions.append(button('Criar nova versão', () => draft(row)));
        card.append(actions);
      }
      history.append(card);
    }
    if (next) {
      const more = button('Versões anteriores', () => load(next));
      more.className = 'hl-more';
      history.append(more);
    }
  }
  if (canWrite) toolbar.append(button('Preparar relatório', () => draft()));
  if (canWrite && discipline === 'Nutrição')
    toolbar.append(button('Preparar plano alimentar', () => draft(undefined, planTitle)));
  toolbar.append(button('Atualizar relatórios', () => load()));
  void run(() => load());
}
