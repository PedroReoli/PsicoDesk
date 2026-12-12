const app = document.querySelector('#app');
const permissions = {
  patients: 'Pacientes',
  schedule: 'Agenda',
  records: 'Prontuários',
  billing: 'Financeiro',
  documents: 'Documentos',
  reports: 'Relatórios',
  team: 'Equipe e cargos',
};
const labels = { ...permissions, payments: 'Recebimentos' };
const accessLabels = { none: 'Sem acesso', read: 'Só leitura', write: 'Leitura e edição' };
const field = (key, label, type = 'text', required = true, options) => ({
  key,
  label,
  type,
  required,
  options,
});
const option = (value, label) => [value, label];
const states = {
  active: 'Ativo',
  inactive: 'Inativo',
  archived: 'Arquivado',
  scheduled: 'Agendado',
  confirmed: 'Confirmado',
  completed: 'Concluído',
  cancelled: 'Cancelado',
  no_show: 'Faltou',
  pending: 'Em aberto',
  overdue: 'Vencido',
};
const stateOptions = (...keys) => keys.map((key) => option(key, states[key]));
const configs = {
  patients: [
    field('name', 'Nome completo'),
    field('socialName', 'Nome social', 'text', false),
    field('birthDate', 'Nascimento', 'date', false),
    field('phone', 'Telefone', 'tel', false),
    field('email', 'E-mail', 'email', false),
    field('cpf', 'CPF', 'text', false),
    field('guardian', 'Responsável', 'text', false),
    field('guardianPhone', 'Telefone do responsável', 'tel', false),
    field('status', 'Situação', 'select', true, stateOptions('active', 'inactive', 'archived')),
    field('notes', 'Observações cadastrais', 'textarea', false),
  ],
  schedule: [
    field('patientId', 'Paciente', 'patient'),
    field('professionalId', 'Profissional', 'professional'),
    field('startsAt', 'Início', 'datetime-local'),
    field('endsAt', 'Fim', 'datetime-local'),
    field(
      'status',
      'Situação',
      'select',
      true,
      stateOptions('scheduled', 'confirmed', 'completed', 'cancelled', 'no_show'),
    ),
    field('kind', 'Tipo', 'select', true, [
      ['individual', 'Individual'],
      ['couple', 'Casal'],
      ['family', 'Família'],
      ['group', 'Grupo'],
      ['assessment', 'Avaliação'],
    ]),
    field('cancellationReason', 'Motivo do cancelamento', 'text', false),
  ],
  records: [
    field('patientId', 'Paciente', 'patient'),
    field('body', 'Registro clínico', 'textarea'),
  ],
  billing: [
    field('patientId', 'Paciente', 'patient'),
    field('description', 'Descrição'),
    field('amount', 'Valor (R$)', 'money'),
    field('dueDate', 'Vencimento', 'date'),
    field('status', 'Situação', 'select', true, stateOptions('pending', 'overdue', 'cancelled')),
  ],
  payments: [
    field('chargeId', 'Cobrança', 'charge'),
    field('amount', 'Valor (R$)', 'money'),
    field('paidAt', 'Data e hora', 'datetime-local'),
    field('method', 'Forma de pagamento', 'select', true, [
      ['cash', 'Dinheiro'],
      ['pix', 'Pix'],
      ['card', 'Cartão'],
      ['transfer', 'Transferência'],
      ['other', 'Outro'],
    ]),
  ],
  documents: [
    field('patientId', 'Paciente', 'patient', false),
    field('title', 'Título'),
    field('type', 'Tipo', 'select', true, [
      ['declaration', 'Declaração'],
      ['receipt', 'Recibo'],
      ['report', 'Relatório'],
      ['consent', 'Consentimento'],
      ['other', 'Outro'],
    ]),
    field('content', 'Conteúdo', 'textarea'),
  ],
};
const appendOnlyModules = new Set(['records', 'payments']);
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const datetime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
let me;
let revision = 0;

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function button(text, action, primary = false) {
  const target = el('button', text, primary ? 'primary' : undefined);
  target.type = 'button';
  target.addEventListener('click', action);
  return target;
}
function status() {
  const node = el('p', '', 'status');
  node.setAttribute('role', 'status');
  return node;
}
function report(node, text, failed = false) {
  node.setAttribute('role', failed ? 'alert' : 'status');
  node.textContent = text;
}
class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
async function request(path, method = 'GET', body) {
  const response = await fetch('./api/' + path, {
    method,
    headers: {
      'X-PsicoDesk-Clinic': '1',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (response.status === 204) return undefined;
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && me) showLogin('A sessão terminou. Entre novamente.');
    throw new RequestError(
      response.status,
      data.message ?? 'Não foi possível concluir a operação.',
    );
  }
  return data;
}
function makeInput(spec, value) {
  const label = el('label', spec.label);
  const control = el(
    spec.type === 'textarea' ? 'textarea' : spec.type === 'select' ? 'select' : 'input',
  );
  control.name = spec.key;
  control.required = spec.required;
  if (control.tagName === 'INPUT') control.type = spec.type === 'money' ? 'number' : spec.type;
  if (spec.type === 'money') {
    control.min = '0.01';
    control.max = '20000000';
    control.step = '0.01';
  }
  if (spec.options) {
    for (const [key, name] of spec.options) {
      const entry = el('option', name);
      entry.value = key;
      control.append(entry);
    }
  }
  if (value !== undefined) control.value = value;
  label.append(control);
  return label;
}
function form(section, specs, defaults, submitText, onSubmit) {
  const node = el('form');
  const inputs = el('div', undefined, 'grid');
  for (const spec of specs) inputs.append(makeInput(spec, defaults[spec.key]));
  const message = status();
  const submit = el('button', submitText, 'primary');
  submit.type = 'submit';
  node.append(inputs, message, submit);
  node.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    report(message, '');
    try {
      await onSubmit(Object.fromEntries(new FormData(node)), message);
    } catch (error) {
      report(message, error.message, true);
    } finally {
      submit.disabled = false;
    }
  });
  section.append(node);
  return node;
}
function showLogin(message = '', activate = false) {
  revision++;
  me = undefined;
  const area = el('section', undefined, 'card login');
  area.append(el('h1', 'PsicoDesk Clínica'));
  area.append(
    el(
      'p',
      activate
        ? 'Defina uma senha com seu código de ativação.'
        : 'Entre na base compartilhada da sua clínica.',
      'muted',
    ),
  );
  area.append(
    button(activate ? 'Voltar para entrar' : 'Primeiro acesso', () => showLogin('', !activate)),
  );
  if (message) {
    const note = status();
    area.append(note);
    report(note, message);
  }
  const specs = [field('clinicId', 'Código da clínica'), field('username', 'Usuário')];
  if (activate) specs.push(field('code', 'Código de ativação', 'password'));
  specs.push(field('password', 'Senha', 'password'));
  const node = form(
    area,
    specs,
    { clinicId: new URLSearchParams(location.search).get('clinica') ?? '' },
    activate ? 'Definir senha' : 'Entrar',
    async (input, feedback) => {
      await request(activate ? 'activate' : 'login', 'POST', input);
      if (activate) showLogin('Senha definida. Entre com a sua conta.');
      else {
        me = await request('me');
        await openSection(Object.keys(labels).find((key) => has(key)));
        report(feedback, '');
      }
    },
  );
  node.elements.password.minLength = 12;
  node.elements.password.maxLength = 128;
  node.elements.password.autocomplete = activate ? 'new-password' : 'current-password';
  node.elements.username.autocomplete = 'username';
  app.replaceChildren(area);
}
function has(key, mode = 'read') {
  const level = me.permissions[key === 'payments' ? 'billing' : key];
  return mode === 'write' ? level === 'write' : level !== 'none';
}
function localDate(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function recordValue(value, spec) {
  if (!value) return value;
  if (spec.type === 'datetime-local') return localDate(value);
  if (spec.type === 'money') return String(value / 100);
  return String(value);
}
function recordData(values, specs) {
  return Object.fromEntries(
    specs
      .filter((spec) => values[spec.key] !== '')
      .map((spec) => {
        const value = values[spec.key];
        if (spec.type === 'datetime-local') return [spec.key, new Date(value).toISOString()];
        if (spec.type === 'money') return [spec.key, Math.round(Number(value) * 100)];
        return [spec.key, value];
      }),
  );
}
async function directory(module) {
  let next;
  const items = [];
  do {
    const page = await request(
      'entries/' + module + (next ? '?before=' + encodeURIComponent(next) : ''),
    );
    items.push(...page.items);
    next = page.next;
  } while (next);
  return items;
}
async function editor(section, key, record, afterSave, fixed = {}) {
  const source = { ...record?.data, ...fixed };
  const panel = el('section', undefined, 'card stack');
  panel.append(
    el('h2', fixed.amendmentOf ? 'Adicionar adendo' : record ? 'Editar registro' : 'Novo registro'),
  );
  panel.append(button('Fechar', () => panel.remove()));
  const configsForEditor = configs[key].filter((spec) => !Object.hasOwn(fixed, spec.key));
  const specs = await Promise.all(
    configsForEditor.map(async (spec) => {
      if (spec.type === 'patient' && has('patients')) {
        const patients = await directory('patients');
        return {
          ...spec,
          type: 'select',
          options: [['', 'Selecione'], ...patients.map((item) => [item.id, item.data.name])],
        };
      }
      if (spec.type === 'professional') {
        const staff = await request('professionals');
        return {
          ...spec,
          type: 'select',
          options: [['', 'Selecione'], ...staff.map((person) => [person.id, person.name])],
        };
      }
      if (spec.type === 'charge') {
        const charges = await directory('billing');
        return {
          ...spec,
          type: 'select',
          options: [
            ['', 'Selecione'],
            ...charges
              .filter((item) => item.data.status !== 'cancelled' && item.paid < item.data.amount)
              .map((item) => [
                item.id,
                item.data.description + ' · ' + money.format((item.data.amount - item.paid) / 100),
              ]),
          ],
        };
      }
      return spec.type === 'patient'
        ? { ...spec, type: 'text', label: 'Identificador do paciente' }
        : spec;
    }),
  );
  const defaults = Object.fromEntries(
    specs.map((spec) => {
      const candidate = source[spec.key];
      return [
        spec.key,
        candidate === undefined && !spec.options ? '' : recordValue(candidate, spec),
      ];
    }),
  );
  const requestId = record ? undefined : crypto.randomUUID();
  form(panel, specs, defaults, 'Salvar', async (values) => {
    await request('entries/' + key + (record ? '/' + record.id : ''), record ? 'PUT' : 'POST', {
      data: { ...recordData(values, specs), ...fixed },
      ...(record ? { version: record.version } : { requestId }),
    });
    await afterSave();
  });
  section.replaceChildren(panel);
  panel.querySelector('input, select, textarea')?.focus();
}
function display(spec, value, names) {
  if (spec.type === 'money') return money.format(Number(value) / 100);
  if (spec.type === 'datetime-local') return datetime.format(new Date(value));
  if (spec.type === 'patient' || spec.type === 'professional' || spec.type === 'charge')
    return names.get(value) ?? value;
  return spec.options?.find(([key]) => value === key)?.[1] ?? value;
}
async function recordsPage(area, key) {
  const feedback = status();
  const edit = el('div');
  const list = el('div', undefined, 'items');
  const refresh = () => openSection(key);
  async function openEditor(record, fixed) {
    try {
      await editor(edit, key, record, refresh, fixed);
    } catch (error) {
      report(feedback, error.message, true);
    }
  }
  const header = area.querySelector('.toolbar');
  if (has(key, 'write')) header.append(button('Novo registro', () => openEditor(), true));
  header.append(button('Atualizar', refresh));
  area.append(feedback, edit, list);
  const names = new Map();
  const lookups = [];
  if (key !== 'patients' && has('patients'))
    lookups.push(
      directory('patients').then((items) => {
        for (const item of items) names.set(item.id, item.data.name);
      }),
    );
  if (key === 'schedule')
    lookups.push(
      request('professionals').then((people) => {
        for (const person of people) names.set(person.id, person.name);
      }),
    );
  if (key === 'payments')
    lookups.push(
      directory('billing').then((items) => {
        for (const item of items) names.set(item.id, item.data.description);
      }),
    );
  async function load(before) {
    const page = request(
      'entries/' + key + (before ? '?before=' + encodeURIComponent(before) : ''),
    );
    const [{ items, next }] = await Promise.all([page, ...lookups]);
    if (!before) list.replaceChildren();
    list.querySelector('.more')?.remove();
    if (!before && !items.length) list.append(el('p', 'Nenhum registro encontrado.', 'muted'));
    for (const record of items) {
      const item = el('article', undefined, 'card item');
      const data = record.data;
      item.append(
        el(
          'h2',
          data.name ??
            data.title ??
            data.description ??
            (data.amendmentOf ? 'Adendo' : labels[key]),
        ),
      );
      item.append(el('small', 'Registrado em ' + datetime.format(new Date(record.createdAt))));
      if (key === 'patients') item.append(el('small', 'Identificador: ' + record.id));
      for (const spec of configs[key]) {
        if (data[spec.key] !== undefined && data[spec.key] !== '')
          item.append(el('p', spec.label + ': ' + display(spec, data[spec.key], names)));
      }
      if (key === 'billing')
        item.append(
          el(
            'p',
            record.paid === data.amount
              ? 'Quitado'
              : 'Saldo: ' + money.format((data.amount - record.paid) / 100),
          ),
        );
      const actions = el('div', undefined, 'actions');
      if (has(key, 'write') && !appendOnlyModules.has(key))
        actions.append(button('Editar', () => openEditor(record)));
      if (key === 'records' && has(key, 'write'))
        actions.append(
          button('Adicionar adendo', () =>
            openEditor(undefined, { patientId: data.patientId, amendmentOf: record.id }),
          ),
        );
      if (key === 'patients' && me.owner)
        actions.append(
          button('Vínculos clínicos', async () => {
            try {
              await editLinks(edit, record, refresh);
            } catch (error) {
              report(feedback, error.message, true);
            }
          }),
        );
      if (actions.childElementCount) item.append(actions);
      list.append(item);
    }
    if (next) {
      const more = button('Carregar registros anteriores', async () => {
        more.disabled = true;
        try {
          await load(next);
        } catch (error) {
          more.disabled = false;
          report(feedback, error.message, true);
        }
      });
      more.className = 'more';
      list.append(more);
    }
  }
  let paginated = false;
  list.addEventListener('click', (event) => {
    if (event.target instanceof HTMLElement && event.target.classList.contains('more'))
      paginated = true;
  });
  await load();
  if (key === 'schedule') {
    const view = revision;
    const poll = setInterval(async () => {
      if (view !== revision) {
        clearInterval(poll);
        return;
      }
      if (
        document.hidden ||
        paginated ||
        edit.childElementCount ||
        list.contains(document.activeElement)
      )
        return;
      try {
        await load();
      } catch (error) {
        if (error.status === 403) {
          clearInterval(poll);
          await openSection();
        } else if (error.status !== 401) {
          report(feedback, 'Falha ao atualizar a agenda. Tente novamente.', true);
        }
      }
    }, 45_000);
  }
}
async function editLinks(target, patient, refresh) {
  const [people, linked] = await Promise.all([
    request('professionals'),
    request('patients/' + patient.id + '/links'),
  ]);
  const panel = el('section', undefined, 'card stack');
  panel.append(el('h2', 'Vínculos clínicos · ' + patient.data.name));
  panel.append(button('Fechar', () => panel.remove()));
  const linkForm = form(panel, [], {}, 'Salvar vínculos', async () => {
    const selected = Array.from(new FormData(linkForm).getAll('professional'));
    await request('patients/' + patient.id + '/links', 'PUT', selected);
    await refresh();
  });
  const inputSection = linkForm.firstChild;
  for (const person of people) {
    const label = el('label', undefined, 'check');
    const input = el('input');
    input.type = 'checkbox';
    input.name = 'professional';
    input.value = person.id;
    input.checked = linked.includes(person.id);
    label.append(input, person.name);
    inputSection.append(label);
  }
  target.replaceChildren(panel);
}
async function teamPage(area) {
  const { roles, staff } = await request('team');
  const editorArea = el('div');
  const feedback = status();
  const refresh = () => openSection('team');
  area.append(feedback, editorArea);
  function editRole(role) {
    const panel = el('section', undefined, 'card stack');
    panel.append(el('h2', role ? 'Editar cargo' : 'Criar cargo'));
    panel.append(button('Fechar', () => panel.remove()));
    const specs = [
      field('name', 'Nome do cargo'),
      ...Object.entries(permissions).map(([key, name]) =>
        field(
          key,
          name,
          'select',
          true,
          Object.entries(accessLabels).filter(
            ([mode]) => mode !== 'write' || !['reports', 'team'].includes(key),
          ),
        ),
      ),
      field('scope', 'Escopo de pacientes', 'select', true, [
        ['linked', 'Pacientes vinculados'],
        ['all', 'Toda a clínica (prontuário exige vínculo)'],
      ]),
    ];
    form(
      panel,
      specs,
      {
        name: role?.name ?? '',
        ...role?.permissions,
        scope: role?.linkedPatientsOnly === false ? 'all' : 'linked',
      },
      'Salvar cargo',
      async (values) => {
        const { name, scope, ...access } = values;
        await request('roles' + (role ? '/' + role.id : ''), role ? 'PUT' : 'POST', {
          name,
          permissions: access,
          linkedPatientsOnly: scope === 'linked',
          ...(role ? { version: role.version } : {}),
        });
        await refresh();
      },
    );
    editorArea.replaceChildren(panel);
  }
  const roleOptions = roles.map((role) => [role.id, role.name]);
  function showCode(code, username) {
    const panel = el('section', undefined, 'card stack');
    panel.append(
      el('h2', 'Código de ativação'),
      el(
        'p',
        'Envie estes dados ao funcionário por um canal privado. O código expira em 24 horas.',
      ),
    );
    panel.append(
      el('p', 'Clínica: ' + me.clinicId),
      el('p', 'Usuário: ' + username),
      el('code', code),
    );
    panel.append(button('Concluir', refresh, true));
    editorArea.replaceChildren(panel);
  }
  if (me.owner) {
    const bar = area.querySelector('.toolbar');
    bar.append(button('Criar cargo', () => editRole(), true));
    bar.append(
      button('Gerar código de migração', async () => {
        try {
          const { code } = await request('import/code', 'POST');
          const panel = el('section', undefined, 'card stack');
          panel.append(
            el('h2', 'Migração da cópia local'),
            el(
              'p',
              'Cadastre os profissionais com os mesmos nomes de usuário do desktop. No computador de origem, abra Configurações → Clínica Multi-PC e informe este endereço e o código. Validade de 30 minutos.',
            ),
            el('code', location.origin + '/clinic/'),
            el('code', code),
            button('Fechar', () => panel.remove()),
          );
          editorArea.replaceChildren(panel);
        } catch (error) {
          report(feedback, error.message, true);
        }
      }),
    );
    if (roles.length)
      bar.append(
        button('Convidar funcionário', () => {
          const panel = el('section', undefined, 'card stack');
          panel.append(el('h2', 'Convidar funcionário'));
          form(
            panel,
            [
              field('name', 'Nome'),
              field('username', 'Usuário'),
              field('roleId', 'Cargo', 'select', true, roleOptions),
            ],
            {},
            'Gerar código',
            async (values) =>
              showCode((await request('team', 'POST', values)).code, values.username),
          );
          editorArea.replaceChildren(panel);
        }),
      );
  }
  const roleList = el('section', undefined, 'stack');
  roleList.append(el('h2', 'Cargos'));
  if (!roles.length) roleList.append(el('p', 'Crie um cargo antes de convidar a equipe.', 'muted'));
  for (const role of roles) {
    const card = el('article', undefined, 'card item');
    card.append(el('h3', role.name));
    card.append(
      el(
        'p',
        Object.entries(role.permissions)
          .filter(([, mode]) => mode !== 'none')
          .map(([key, mode]) => permissions[key] + ' · ' + accessLabels[mode])
          .join(' / ') || 'Sem módulos liberados',
      ),
    );
    if (me.owner) card.append(button('Editar cargo', () => editRole(role)));
    roleList.append(card);
  }
  const personList = el('section', undefined, 'stack');
  personList.append(el('h2', 'Pessoas'));
  for (const person of staff) {
    const card = el('article', undefined, 'card item');
    card.append(
      el('h3', person.name),
      el(
        'p',
        person.username +
          ' · ' +
          (person.roleId ? roles.find((role) => role.id === person.roleId)?.name : 'Titular') +
          ' · ' +
          (!person.active ? 'Inativo' : person.pending ? 'Aguardando ativação' : 'Ativo'),
      ),
    );
    if (me.owner && person.roleId) {
      form(
        card,
        [
          field('roleId', 'Cargo', 'select', true, roleOptions),
          field('active', 'Acesso', 'select', true, [
            ['true', 'Ativo'],
            ['false', 'Inativo'],
          ]),
        ],
        { roleId: person.roleId, active: String(person.active) },
        'Salvar acesso',
        async (values) => {
          await request('team/' + person.id, 'PUT', {
            roleId: values.roleId,
            active: values.active === 'true',
          });
          await refresh();
        },
      );
      if (person.active)
        card.append(
          button(person.pending ? 'Gerar novo código' : 'Redefinir senha', async () => {
            if (
              !person.pending &&
              !confirm('Revogar os acessos atuais e gerar um código de ativação?')
            )
              return;
            try {
              showCode(
                (await request('team/' + person.id + '/reset', 'POST')).code,
                person.username,
              );
            } catch (error) {
              report(feedback, error.message, true);
            }
          }),
        );
    }
    personList.append(card);
  }
  area.append(roleList, personList);
}
async function openSection(key) {
  const view = ++revision;
  try {
    me = await request('me');
    if (view !== revision) return;
    if (!key || !has(key)) key = Object.keys(labels).find((section) => has(section));
    const header = el('header', undefined, 'app-header');
    const brand = el('div');
    brand.append(
      el('strong', me.clinicName),
      el('span', me.name + ' · ' + (me.roleName ?? 'Titular')),
    );
    header.append(
      brand,
      button('Sair', async () => {
        try {
          await request('logout', 'POST');
          showLogin();
        } catch (error) {
          report(feedback, error.message, true);
        }
      }),
    );
    const shell = el('div', undefined, 'shell');
    const nav = el('nav');
    nav.setAttribute('aria-label', 'Módulos');
    for (const [section, title] of Object.entries(labels)) {
      if (!has(section)) continue;
      const link = button(title, () => openSection(section));
      if (section === key) link.setAttribute('aria-current', 'page');
      nav.append(link);
    }
    const area = el('section', undefined, 'content');
    const toolbar = el('div', undefined, 'toolbar');
    toolbar.append(el('h1', labels[key] ?? 'Acesso à clínica'));
    const feedback = status();
    area.append(toolbar, feedback);
    shell.append(nav, area);
    app.replaceChildren(header, shell);
    try {
      if (!key) area.append(el('p', 'Seu cargo ainda não tem acesso aos módulos.'));
      else if (key === 'team') await teamPage(area);
      else if (key === 'reports') {
        for (const { module, count } of await request('reports')) {
          const card = el('article', undefined, 'card item');
          card.append(el('h2', labels[module]), el('p', String(count)));
          area.append(card);
        }
      } else await recordsPage(area, key);
    } catch (error) {
      report(feedback, error.message, true);
    }
  } catch (error) {
    if (view === revision)
      showLogin(error.status === 401 ? '' : 'Não foi possível conectar à clínica.');
  }
}

void openSection();
