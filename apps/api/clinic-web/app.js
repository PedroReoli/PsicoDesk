import { operationsPage } from './operations.js';
import { historyEntry, historyFilter } from './history-filter.js';
import { dentalHistory } from './odontogram.js';
import { researchBoard } from './research.js';
import { attendanceReport } from './attendance.js';
import { careSummary } from './summary.js';
import { groupBoard } from './groups.js';
import { consentBoard } from './consents.js';
import { observationBoard } from './observations.js';
import { followUpBoard } from './follow-ups.js';
import { reportWorkspace } from './reports.js';
import { careEditor, disciplines, sharedPreview, encounterText } from './care.js';
const app = document.querySelector('#app');
const permissions = {
  patients: 'Pacientes',
  schedule: 'Agenda',
  records: 'Prontuários',
  billing: 'Financeiro',
  documents: 'Documentos',
  reports: 'Relatórios',
  research: 'Pesquisa',
  team: 'Equipe e cargos',
};
const roleLabels = {
  ...permissions,
  reception: 'Recepção e espera',
  careReports: 'Relatórios clínicos',
};
const labels = {
  ...permissions,
  operations: 'Gestão da clínica',
  audit: 'Auditoria',
  payments: 'Recebimentos',
};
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
    field(
      'reminderChannel',
      'Lembretes de agenda (confira a autorização e o número com + e DDD)',
      'select',
      false,
      [
        ['none', 'Não enviar'],
        ['whatsapp', 'WhatsApp autorizado pelo destinatário'],
      ],
    ),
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
    field('body', 'Texto livre ou complemento', 'textarea', false),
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
const favorites = new Set();
let recent = [];
let compactNav = false;
let revision = 0;
let generation = 0;
let deadline = Infinity,
  absolute = Infinity;
let warningTimer;
const warning = el('p', '', 'session-warning');
warning.setAttribute('role', 'alert');
function resetWarning() {
  clearTimeout(warningTimer);
  warning.remove();
}
let lockTimer,
  activityTimer,
  lastPulse = 0;
function clearSession() {
  favorites.clear();
  recent = [];
  compactNav = false;
  revision++;
  generation++;
  me = undefined;
  clearTimeout(lockTimer);
  resetWarning();
  clearTimeout(activityTimer);
  activityTimer = undefined;
  deadline = absolute = Infinity;
  lastPulse = 0;
}
function overdue() {
  if (Date.now() < deadline) return false;
  showLogin('A sessão terminou. Entre novamente.');
  return true;
}
function arm(deadlineMs) {
  deadline = Math.min(deadlineMs, absolute);
  clearTimeout(lockTimer);
  resetWarning();
  warningTimer = setTimeout(
    () => {
      if (!me || overdue()) return;
      warning.textContent =
        deadline === absolute
          ? 'Sua sessão chega ao limite em menos de um minuto. Salve o trabalho e entre novamente.'
          : 'Bloqueio em menos de um minuto. Salve o trabalho. Digite ou clique para continuar.';
      document.body.append(warning);
    },
    Math.max(0, deadline - Date.now() - 60000),
  );
  lockTimer = setTimeout(
    () => {
      if (!overdue()) arm(deadline);
    },
    Math.max(0, deadline - Date.now()),
  );
}
function noteInput(event) {
  if (overdue()) {
    event.stopImmediatePropagation();
    event.preventDefault();
    return;
  }
  if (!me || !event.isTrusted || activityTimer !== undefined) return;
  const scheduled = Date.now();
  activityTimer = setTimeout(
    async () => {
      activityTimer = undefined;
      if (!me || overdue() || Date.now() - scheduled > 35000) return;
      const started = (lastPulse = Date.now());
      try {
        await request('session/activity', 'POST');
        arm(started + 900000);
      } catch {
        // A failed heartbeat never extends local access.
      }
    },
    Math.max(0, lastPulse + 30000 - Date.now()),
  );
}
for (const name of ['pointerdown', 'keydown', 'wheel', 'input'])
  window.addEventListener(name, noteInput, true);
window.addEventListener('focus', overdue);
document.addEventListener('visibilitychange', overdue);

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
  if (overdue()) throw new RequestError(401, 'Sessão expirada.');
  const issued = generation,
    started = Date.now();
  const response = await fetch('./api/' + path, {
    method,
    headers: {
      'X-Healthly-Clinic': '1',
      ...(me ? { 'X-Healthly-Actor': me.id } : {}),
      ...(me?.sessionBinding ? { 'X-Healthly-Session': me.sessionBinding } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = response.status === 204 ? undefined : await response.json();
  if (issued !== generation || overdue()) throw new RequestError(401, 'Sessão encerrada.');
  if (response.ok && path === 'me' && !me && Number.isFinite(data.idleMs)) {
    absolute = started + data.absoluteMs;
    arm(started + data.idleMs);
    if (overdue()) throw new RequestError(401, 'Sessão expirada.');
  }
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
const navigationIcons = {
  operations: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  patients:
    'M15 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M16 4q6 3 0 6 M17 13q5 1 5 7',
  schedule: 'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 14h2 M14 14h2 M8 17h2',
  records: 'M6 4h12a2 2 0 0 1 2 2v15H4V6a2 2 0 0 1 2-2 M9 3h6v4H9z M8 13h2l2-3 2 6 2-3h1',
  billing: 'M3 6h18v13H3z M3 10h18 M7 15h4',
  payments: 'M3 7h17v14H3z M3 7l14-4v4 M21 12h-6v5h6z',
  documents: 'M5 3h9l5 5v13H5z M14 3v6h5 M9 13h6 M9 17h5',
  reports: 'M3 3v18h18 M8 16v-4 M13 16V6 M18 16V9',
  research: 'M9 3h6 M10 3v7L4 20q0 1 1 1h14q1 0 1-1l-6-10V3 M8 14h8',
  team: 'M5 5h14v15H5z M9 3h6v4H9z M12 11v5 M9.5 13.5h5',
  audit: 'M12 2l8 4v6q0 6-8 10-8-4-8-10V6z M8 12l3 3 5-6',
};
function navIcon(section) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({
    viewBox: '0 0 24 24',
    width: '19',
    height: '19',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.65',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  }))
    svg.setAttribute(k, v);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', navigationIcons[section]);
  svg.append(path);
  return svg;
}
function showLogin(message = '', activate = false) {
  clearSession();
  const area = el('section', undefined, 'card login');
  area.append(
    el('div', 'Healthly', 'wordmark'),
    el('h1', activate ? 'Primeiro acesso' : 'Entrar na clínica'),
  );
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
  if (!activate)
    specs.push(
      field('factor', 'Código do autenticador ou de recuperação (se ativado)', 'password', false),
    );
  const node = form(
    area,
    specs,
    { clinicId: new URLSearchParams(location.search).get('clinica') ?? '' },
    activate ? 'Definir senha' : 'Entrar',
    async (input, feedback) => {
      if (!input.factor) delete input.factor;
      try {
        await request(activate ? 'activate' : 'login', 'POST', input);
      } catch (error) {
        if (!activate && error.status === 401) {
          node.elements.factor.value = '';
          throw new Error(
            'Confira clínica, usuário, senha e código. Após cinco falhas do segundo fator, aguarde cinco minutos.',
          );
        }
        throw error;
      }
      if (activate) showLogin('Senha definida. Entre com a sua conta.');
      else {
        await openSection();
        report(feedback, '');
      }
    },
  );
  node.elements.password.minLength = 12;
  node.elements.password.maxLength = 128;
  node.elements.password.autocomplete = activate ? 'new-password' : 'current-password';
  node.elements.username.autocomplete = 'username';
  if (!activate) {
    node.elements.factor.autocomplete = 'one-time-code';
    node.elements.factor.maxLength = 32;
  }
  app.replaceChildren(area);
}
function has(key, mode = 'read') {
  if (me.permissions.mfaPolicy === 'required' && !me.mfaEnabled) return false;
  if (key === 'operations') return me.owner || (has('patients') && has('reception', mode));
  if (key === 'audit') return me.owner && mode === 'read';
  const level = me.permissions[key === 'payments' ? 'billing' : key];
  return mode === 'write' ? level === 'write' : ['read', 'write'].includes(level);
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
      (module === 'care' ? 'care/patients' : 'entries/' + module) +
        (next ? '?before=' + encodeURIComponent(next) : ''),
    );
    items.push(...page.items);
    next = page.next;
  } while (next);
  return items;
}
async function editor(section, key, record, afterSave, fixed = {}, fixedName = '') {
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
          options: [
            ['', 'Selecione'],
            ...staff.map((person) => [
              person.id,
              [person.name, person.discipline, person.registration].filter(Boolean).join(' · '),
            ]),
          ],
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
  let composeNote;
  const entryForm = form(panel, specs, defaults, 'Salvar', async (values) => {
    if (composeNote) {
      const patientId = fixed.patientId ?? values.patientId;
      await request('patients/' + encodeURIComponent(patientId) + '/encounters', 'POST', {
        requestId,
        ...composeNote(values.body, true),
        appointmentId: fixed.appointmentId,
      });
      await afterSave();
      return;
    }
    await request('entries/' + key + (record ? '/' + record.id : ''), record ? 'PUT' : 'POST', {
      data: { ...recordData(values, specs), ...fixed },
      ...(record ? { version: record.version } : { requestId }),
    });
    await afterSave();
  });
  if (key === 'records') {
    const body = entryForm.elements.namedItem('body');
    if (fixed.amendmentOf) {
      body.required = true;
      body.minLength = 10;
    } else {
      const guide = el('div', undefined, 'care');
      if (fixed.patientId) panel.querySelector('h2').textContent = 'Novo registro · ' + fixedName;
      entryForm.firstChild.after(guide);
      guide.after(body.parentElement);
      composeNote = careEditor(guide, me.discipline, '');
      const preview = el('section', undefined, 'record-preview');
      body.parentElement.after(preview);
      sharedPreview(preview, () => {
        const entry = composeNote(body.value, true);
        return encounterText(
          entry.template,
          entry.occurredAt,
          entry.modality,
          Object.keys(entry.fields),
          entry.fields,
          entry.notes,
        );
      });
    }
  }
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
function amendmentContext(record, read) {
  const panel = el('section', undefined, 'amendment-context');
  const trail = el('div');
  const feedback = status();
  const start = record.data.amendmentOf;
  let next = start;
  const seen = new Set([record.id]);
  let generation = 0;
  const close = button('Fechar contexto', () => {
    generation++;
    seen.clear();
    seen.add(record.id);
    next = start;
    trail.replaceChildren();
    report(feedback, '');
    close.hidden = true;
    more.hidden = false;
    more.disabled = false;
    more.textContent = 'Ver registro anterior';
    more.focus();
  });
  close.hidden = true;
  const more = button('Ver registro anterior', async () => {
    if (more.disabled || !next) return;
    const version = ++generation;
    more.disabled = true;
    report(feedback, 'Consultando registro…');
    try {
      if (seen.has(next)) throw new Error('Referência circular no histórico.');
      const parent = await read(next);
      if (version !== generation || !panel.isConnected) return;
      if (parent.id !== next) throw new Error('Referência incompatível com este adendo.');
      seen.add(parent.id);
      next = parent.data.amendmentOf;
      const block = el('div', undefined, 'prior-record');
      const title = el('strong', next ? 'Adendo anterior' : 'Registro original');
      title.tabIndex = -1;
      block.append(
        title,
        el(
          'small',
          datetime.format(new Date(parent.createdAt)) +
            ' · ' +
            (parent.data.author || parent.professionalId || 'Registro anterior'),
        ),
        el('p', parent.data.body),
      );
      trail.append(block);
      close.hidden = false;
      more.hidden = !next;
      more.textContent = 'Ver registro anterior';
      report(feedback, '');
      title.focus();
    } catch (error) {
      if (version === generation && panel.isConnected)
        report(
          feedback,
          error.status === 404 ? 'Registro anterior indisponível neste histórico.' : error.message,
          true,
        );
    } finally {
      if (version === generation) more.disabled = false;
    }
  });
  panel.append(trail, feedback, more, close);
  return panel;
}

async function recordsPage(area, key, patientId, restricted = false) {
  const feedback = status();
  const edit = el('div');
  const list = el('div', undefined, 'items');
  const refresh = () => openSection(key, patientId, restricted);
  const filters = el('div', undefined, 'grid');
  const query = makeInput(
    field('query', 'Pesquisar em ' + labels[key].toLowerCase(), 'search', false),
    '',
  ).lastChild;
  filters.append(query.parentElement);
  if (key === 'patients' && me.owner)
    filters.append(
      button('Pedidos sem resposta', async () => {
        try {
          const result = await request('patient/inbox');
          edit.replaceChildren(
            el('h2', 'Pedidos do portal'),
            el(
              'p',
              result.items.length
                ? 'Até 100 conversas, começando pelas mais antigas.'
                : 'Nenhum pedido aguardando resposta.',
            ),
          );
          for (const r of result.items)
            edit.append(
              button(r.name + ' · ' + datetime.format(new Date(r.at)), () =>
                patientAccess(edit, { id: r.id, data: { name: r.name } }),
              ),
            );
        } catch (e) {
          report(feedback, e.message, true);
        }
      }),
    );
  const normalize = (value) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const index = new WeakMap();
  const controls = {};
  function criteria() {
    return historyFilter({
      query: query.value,
      ...Object.fromEntries(
        Object.entries(controls).map(([name, control]) => [name, control.value]),
      ),
    });
  }
  if (key === 'records') {
    for (const spec of [
      ...(!restricted ? [field('author', 'Profissional responsável', 'text', false)] : []),
      field('from', 'Registrado a partir de', 'date', false),
      field('to', 'Registrado até', 'date', false),
      field('kind', 'Tipo de lançamento', 'select', false, [
        ['', 'Todos'],
        ['original', 'Registros originais'],
        ['amendment', 'Adendos'],
      ]),
    ]) {
      const label = makeInput(spec, '');
      controls[spec.key] = label.lastChild;
      label.lastChild.addEventListener('input', filterItems);
      filters.append(label);
    }
    filters.append(
      button('Limpar filtros', () => {
        query.value = '';
        for (const control of Object.values(controls)) control.value = '';
        filterItems();
        query.focus();
      }),
    );
  }
  const matches = status();
  const activeView = revision;
  let cursor;
  let scanning = false;
  let cancelled = false;
  const scanLabel = 'Pesquisar em todo o histórico';
  const dentalScan =
    key === 'records' && patientId && !restricted && me.discipline === 'Odontologia';
  const scan = button(scanLabel, async () => {
    if (scanning) {
      cancelled = true;
      scan.disabled = true;
      return;
    }
    if (criteria().invalid || (!criteria().active && !dentalScan)) {
      query.focus();
      return;
    }
    scanning = true;
    cancelled = false;
    scan.textContent = 'Interromper pesquisa';
    list.querySelector('.more')?.remove();
    report(feedback, '');
    try {
      while (cursor && !cancelled && activeView === revision && area.isConnected) {
        await load(cursor);
      }
    } catch (error) {
      if (error.status === 403) {
        await openSection();
        return;
      }
      report(feedback, 'Pesquisa incompleta. ' + error.message, true);
    } finally {
      scanning = false;
      scan.disabled = false;
      scan.textContent = scanLabel;
      if (activeView === revision) {
        filterItems();
        showMore();
      }
    }
  });
  scan.hidden = true;
  if (key === 'records' && patientId) filters.append(scan);

  function filterItems() {
    const term = normalize(query.value.trim());
    const filter = criteria();
    let count = 0;
    for (const item of list.querySelectorAll('article')) {
      item.hidden =
        key === 'records'
          ? !filter.matches(index.get(item))
          : !normalize(item.textContent).includes(term);
      if (!item.hidden) count++;
    }
    scan.hidden = !scanning && (filter.invalid || (!filter.active && !dentalScan) || !cursor);
    if (!scanning)
      scan.textContent =
        filter.active || !dentalScan
          ? scanLabel
          : 'Carregar todo o prontuário para consultar dentes';
    matches.textContent = filter.invalid
      ? 'A data inicial deve ser anterior ou igual à data final.'
      : filter.active
        ? count +
          (byPatient && !cursor
            ? ' resultado(s) em todo o histórico selecionado'
            : ' resultado(s) entre os registros carregados')
        : '';
  }
  query.addEventListener('input', filterItems);
  async function openEditor(record, fixed) {
    try {
      if (restricted) {
        const panel = el('section', undefined, 'card stack');
        const requestId = crypto.randomUUID();
        panel.append(
          el(
            'h2',
            (fixed?.amendmentOf ? 'Adendo restrito' : 'Anotação restrita') +
              ' · ' +
              names.get(patientId),
          ),
          button('Fechar', () => panel.remove()),
        );
        const note = form(
          panel,
          [field('body', 'Conteúdo restrito ao autor', 'textarea')],
          {},
          'Salvar anotação restrita',
          async (values) => {
            await request('patients/' + patientId + '/restricted-notes', 'POST', {
              body: values.body,
              requestId,
              amendmentOf: fixed?.amendmentOf,
            });
            await refresh();
          },
        );
        note.elements.body.minLength = 10;
        note.elements.body.maxLength = 20000;
        edit.replaceChildren(panel);
        note.elements.body.focus();
        return;
      }
      await editor(edit, key, record, refresh, fixed, names.get(patientId) ?? patientId);
    } catch (error) {
      report(feedback, error.message, true);
    }
  }
  const header = area.querySelector('.toolbar');
  const byPatient = key === 'records' && has('patients');
  const names = new Map();
  function openFollowUps(id) {
    const workspace = el('section');
    area.replaceChildren(button('Voltar ao prontuário', refresh), workspace);
    followUpBoard(workspace, {
      userId: me.id,
      patientId: id,
      patientName: names.get(id),
      canWrite: has('records', 'write'),
      list: (params) => {
        const query = new URLSearchParams(
          Object.entries(params).filter(([, value]) => value !== undefined),
        );
        return request('care/follow-ups?' + query);
      },
      team: (patient) => request('patients/' + patient + '/follow-up-team'),
      save: (patient, input) => request('patients/' + patient + '/follow-ups', 'POST', input),
      openPatient: (patient) => openSection('records', patient),
    });
  }
  if (byPatient) {
    if (!restricted) header.append(button('Pendências da equipe', () => openFollowUps()));
    const patients = await directory('care');
    for (const patient of patients)
      names.set(
        patient.id,
        [patient.name, patient.birthDate?.split('-').reverse().join('/'), patient.id.slice(0, 8)]
          .filter(Boolean)
          .join(' · '),
      );
    const options = [...names.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
    if (!restricted)
      header.append(
        button('Atendimentos em grupo', () => {
          const workspace = el('section');
          area.replaceChildren(button('Voltar ao prontuário', refresh), workspace);
          groupBoard(workspace, {
            patients: options,
            canWrite: has('records', 'write'),
            list: (before) =>
              request('care/groups' + (before ? '?before=' + encodeURIComponent(before) : '')),
            amendments: (id, before) =>
              request(
                'care/groups/' +
                  encodeURIComponent(id) +
                  '/amendments' +
                  (before ? '?before=' + before : ''),
              ),
            amend: (id, input) =>
              request('care/groups/' + encodeURIComponent(id) + '/amendments', 'POST', input),
            save: (input) => request('care/groups', 'POST', input),
          });
        }),
      );
    const picker = makeInput(
      field('patient', 'Paciente vinculado', 'select', true, [['', 'Selecione'], ...options]),
      patientId ?? '',
    );
    picker
      .querySelector('select')
      .addEventListener('change', (event) => openSection(key, event.target.value));
    area.append(picker);
    if (!names.has(patientId)) {
      area.append(
        el(
          'p',
          patients.length
            ? 'Selecione um paciente para consultar o prontuário.'
            : 'Não há pacientes vinculados ao seu usuário.',
        ),
      );
      return;
    }
  }
  if (byPatient) {
    const scope = el('section', undefined, 'card stack');
    scope.append(
      el('h2', restricted ? 'Minhas anotações restritas' : 'Prontuário compartilhado'),
      el(
        'p',
        restricted
          ? 'Somente sua conta com vínculo ativo pode consultar estas anotações no portal. Elas ficam nos backups. Registre também no prontuário o necessário para o cuidado.'
          : 'A equipe vinculada com permissão de leitura pode consultar estas evoluções.',
      ),
      button(restricted ? 'Voltar ao prontuário' : 'Minhas anotações restritas', () =>
        openSection(key, patientId, !restricted),
      ),
    );
    area.append(scope);
    if (!restricted) {
      scope.append(
        button('Linha do tempo', async () => {
          const panel = el('section', undefined, 'stack');
          area.replaceChildren(
            button('Voltar ao prontuário', refresh),
            el('h2', names.get(patientId)),
            panel,
          );
          const from = 'patients/' + patientId + '/';
          const sources = [
            ['Evolução', 'encounters'],
            ['Observação', 'observations'],
            ['Consentimento', 'consents'],
          ];
          let rows = [];
          const display = () => {
            panel.replaceChildren(
              el(
                'p',
                'Por data de registro. Inclui lançamentos históricos e correções. Confira a situação vigente no módulo de origem.',
              ),
            );
            for (const r of rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
              const a = el('article', undefined, 'card stack');
              a.append(
                el('small', datetime.format(new Date(r.at))),
                el('h3', r.type),
                el('p', r.body),
              );
              panel.append(a);
            }
            if (!rows.length) panel.append(el('p', 'Sem registros até o momento.'));
            for (const [label, key, next] of sources)
              if (next) panel.append(button('Mais registros · ' + label, () => load(key)));
          };
          async function load(key) {
            try {
              panel.replaceChildren(el('p', 'Carregando histórico…'));
              const selected = sources.filter((s) => !key || s[1] === key);
              const pages = await Promise.all(
                selected.map(([, route, before]) =>
                  request(from + route + (before ? '?before=' + encodeURIComponent(before) : '')),
                ),
              );
              if (!panel.isConnected) return;
              pages.forEach((page, i) => {
                const source = selected[i];
                source[2] = page.next;
                for (const entry of page.items)
                  rows.push({
                    at: entry.createdAt,
                    type: source[0],
                    body:
                      entry.data?.body ??
                      [
                        entry.author,
                        entry.scope,
                        entry.text,
                        entry.indicator,
                        entry.observedOn,
                        entry.action === 'revoke'
                          ? 'Revogação'
                          : entry.action === 'void'
                            ? 'Anulação'
                            : '',
                      ]
                        .filter(Boolean)
                        .join(' · '),
                  });
              });
              display();
            } catch (error) {
              panel.replaceChildren(el('p', error.message));
            }
          }
          await load();
        }),
      );
      const summary = el('section');
      const path = 'patients/' + patientId + '/care-summary';
      area.append(summary);
      careSummary(summary, {
        patientName: names.get(patientId),
        canWrite: has('records', 'write'),
        compare: (kind, id) => request(path + '/comparison?' + new URLSearchParams({ kind, id })),
        read: (kind, id) =>
          request(path + '?' + new URLSearchParams({ kind, ...(id ? { id } : {}) })),
        save: (input) => request(path, 'POST', input),
      });
    }
    if (!restricted)
      scope.append(button('Acompanhamento deste paciente', () => openFollowUps(patientId)));
    if (!restricted)
      scope.append(
        button('Consentimentos', () => {
          const workspace = el('section');
          const path = 'patients/' + patientId + '/consents';
          area.replaceChildren(button('Voltar ao prontuário', refresh), workspace);
          consentBoard(workspace, {
            patientName: names.get(patientId),
            canWrite: has('records', 'write'),
            list: (before) =>
              request(path + (before ? '?before=' + encodeURIComponent(before) : '')),
            save: (input) => request(path, 'POST', input),
          });
        }),
      );
    if (!restricted)
      scope.append(
        button('Medidas de acompanhamento', () => {
          const workspace = el('section');
          const path = 'patients/' + patientId + '/observations';
          area.replaceChildren(button('Voltar ao prontuário', refresh), workspace);
          observationBoard(workspace, {
            compare: (first, last) =>
              request(path + '/comparison?' + new URLSearchParams({ first, last })),
            patientName: names.get(patientId),
            canWrite: has('records', 'write'),
            list: (before) =>
              request(path + (before ? '?before=' + encodeURIComponent(before) : '')),
            save: (input) => request(path, 'POST', input),
          });
        }),
      );
    if (!restricted && has('careReports'))
      scope.append(
        button('Meus relatórios clínicos', () => {
          const workspace = el('section');
          const path = 'patients/' + patientId + '/care-reports';
          area.replaceChildren(
            button('Voltar ao prontuário', refresh),
            el('h2', names.get(patientId)),
            workspace,
          );
          reportWorkspace(workspace, {
            discipline: me.discipline,
            consents: (before) =>
              request(
                'patients/' +
                  patientId +
                  '/consents' +
                  (before ? '?before=' + encodeURIComponent(before) : ''),
              ),
            canWrite: has('records', 'write') && has('careReports', 'write'),
            list: (before) =>
              request(path + (before ? '?before=' + encodeURIComponent(before) : '')),
            save: (input) => request(path, 'POST', input),
            sign: (id, input) => request(path + '/' + id + '/signature', 'POST', input),
            print: (id) => request(path + '/' + id + '/print', 'POST', {}),
          });
        }),
      );
    if (restricted) query.parentElement.firstChild.textContent = 'Pesquisar em minhas anotações';
  }
  if (has(key, 'write'))
    header.append(
      button(
        restricted ? 'Nova anotação restrita' : 'Novo registro',
        () => openEditor(undefined, byPatient ? { patientId } : {}),
        true,
      ),
    );
  header.append(button('Atualizar', refresh));
  const dental = el('div');
  dental.className = 'hl-chart-slot';
  const addCharts = byPatient && !restricted ? dentalHistory(dental, patientId) : null;
  area.append(feedback, edit);
  if (addCharts) area.append(dental);
  area.append(filters, matches, list);
  const lookups = [];
  if (!byPatient && key !== 'patients' && has('patients'))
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
      (byPatient
        ? 'patients/' + patientId + (restricted ? '/restricted-notes' : '/encounters')
        : 'entries/' + key) + (before ? '?before=' + encodeURIComponent(before) : ''),
    );
    const [{ items, next }] = await Promise.all([page, ...lookups]).catch((error) => {
      if (byPatient && before && activeView === revision && error.status === 403)
        area.replaceChildren();
      throw error;
    });
    if (activeView !== revision) return;
    // A clinical cursor is issued only when at least one older record exists.
    // An empty continuation may indicate that the patient's link was revoked.
    if (byPatient && before && !items.length) {
      area.replaceChildren();
      await openSection('records');
      return;
    }
    if (next && next === before) throw new Error('Não foi possível avançar no histórico.');
    cursor = next;
    addCharts?.(
      items.map(({ id, createdAt, data }) => ({
        id,
        createdAt,
        authorName: data.author,
        body: data.body,
        patientId: data.patientId,
        amendmentOf: data.amendmentOf,
        encounter: data.encounter,
      })),
      Boolean(next),
    );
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
            (data.amendmentOf ? 'Adendo' : restricted ? 'Anotação restrita' : labels[key]),
        ),
      );
      item.append(el('small', 'Registrado em ' + datetime.format(new Date(record.createdAt))));
      if (key === 'records') {
        item.append(
          el(
            'small',
            'Profissional · ' + (data.author || record.professionalId || 'Registro anterior'),
          ),
        );
        if (data.amendmentOf) item.append(el('small', 'Adendo de ' + data.amendmentOf));
        item.append(el('small', 'Registro · ' + record.id));
      }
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
      if (key === 'records')
        index.set(
          item,
          historyEntry({
            id: record.id,
            createdAt: record.createdAt,
            authorName: data.author ?? record.professionalId,
            amendmentOf: data.amendmentOf,
            body: [...item.children].map((child) => child.textContent).join(' '),
          }),
        );
      if (key === 'records' && data.amendmentOf) {
        const subject = patientId || data.patientId;
        item.append(
          amendmentContext(record, async (id) => {
            const scope = restricted ? 'restricted-notes' : 'encounters';
            try {
              const parent = await request(
                'patients/' +
                  encodeURIComponent(subject) +
                  '/' +
                  scope +
                  '/' +
                  encodeURIComponent(id),
              );
              if (activeView !== revision || (!restricted && parent.data.patientId !== subject))
                throw new Error('Registro indisponível neste histórico.');
              return parent;
            } catch (error) {
              if (error.status === 403 && activeView === revision) {
                area.replaceChildren();
                await openSection('records');
              }
              throw error;
            }
          }),
        );
      }
      const actions = el('div', undefined, 'actions');
      if (key === 'billing' && has('billing', 'write') && data.status !== 'cancelled')
        actions.append(
          button('Guia TISS', () => tissForm(edit, record, names.get(data.patientId))),
        );
      if (has(key, 'write') && !appendOnlyModules.has(key))
        actions.append(button('Editar', () => openEditor(record)));
      if (
        key === 'schedule' &&
        has('schedule', 'write') &&
        has('patients') &&
        ['scheduled', 'confirmed'].includes(data.status) &&
        Date.parse(data.startsAt) > Date.now()
      ) {
        const preview = el('div', undefined, 'stack');
        const prepare = button('Preparar lembrete', async () => {
          prepare.disabled = true;
          preview.replaceChildren();
          try {
            const result = await request('schedule/' + record.id + '/reminder', 'POST', {
              version: record.version,
            });
            if (activeView !== revision) return;
            const link = el('a', 'Abrir conversa no WhatsApp');
            link.href =
              'https://wa.me/' +
              result.phone.slice(1) +
              '?text=' +
              encodeURIComponent(result.message);
            link.rel = 'noopener noreferrer';
            link.target = '_blank';
            preview.append(
              el('strong', 'Confira o destinatário · ' + result.phone),
              el('p', result.message),
              el(
                'small',
                'O WhatsApp receberá o número e o texto ao abrir a conversa. Revise antes de enviar.',
              ),
              link,
              button('Fechar prévia', () => preview.replaceChildren()),
            );
          } catch (error) {
            report(
              feedback,
              error.status === 403
                ? 'Confira a autorização de lembretes, o telefone e as permissões da equipe.'
                : error.message,
              true,
            );
          } finally {
            prepare.disabled = false;
          }
        });
        actions.append(prepare, preview);
      }
      if (
        key === 'schedule' &&
        has(key, 'write') &&
        ((data.status === 'scheduled' && Date.parse(data.startsAt) > Date.now()) ||
          (data.status === 'confirmed' &&
            me.videoOrigin &&
            Date.parse(data.endsAt) > Date.now() &&
            Date.parse(data.startsAt) < Date.now() + 86400000))
      ) {
        const video = data.status === 'confirmed';
        const room = el('input');
        room.type = 'url';
        room.autocomplete = 'off';
        const output = el('div', undefined, 'stack');
        let busy = false;
        const offers = el('details', undefined, 'stack');
        offers.append(
          el('summary', 'Oferecer outros horários'),
          el(
            'p',
            'Indique até três opções com a mesma duração. Só o horário original fica reservado até a escolha.',
          ),
        );
        const fields = Array.from({ length: 3 }, (_, index) => {
          const label = el('label', 'Opção ' + (index + 1));
          const input = el('input');
          input.type = 'datetime-local';
          label.append(input);
          offers.append(label);
          return input;
        });
        async function invitation(action) {
          if (busy) return;
          busy = true;
          output.replaceChildren();
          try {
            const result = await request('schedule/' + record.id + '/invitation', 'POST', {
              version: record.version,
              action,
              ...(action === 'video' ? { room: room.value.trim() } : {}),
              ...(action === 'issue' && offers.open
                ? {
                    alternatives: fields
                      .filter((field) => field.value)
                      .map((field) => new Date(field.value).toISOString()),
                  }
                : {}),
            });
            if (activeView !== revision) return;
            record.version = result.version;
            if (!result.invitation) {
              output.append(el('p', 'Convite revogado.'));
              return;
            }
            const label = el(
              'label',
              'Link privado. Compartilhe somente com o destinatário verificado.',
            );
            const input = el('input');
            input.readOnly = true;
            input.value = new URL('reserva#' + result.invitation, location.href).href;
            input.addEventListener('focus', () => input.select());
            label.append(input);
            output.append(
              label,
              el('p', 'Expira em ' + new Date(result.expiresAt).toLocaleString('pt-BR')),
              button('Ocultar link', () => output.replaceChildren()),
            );
            input.focus();
          } catch (error) {
            report(feedback, error.message, true);
          } finally {
            busy = false;
          }
        }
        if (video) {
          const videoPanel = el('details', undefined, 'stack');
          const label = el('label', 'Link privado do Google Meet');
          room.placeholder = 'https://meet.google.com/abc-defg-hij';
          const create = el('a', 'Criar sala no Google Meet');
          create.href = 'https://meet.google.com/new';
          create.target = '_blank';
          create.rel = 'noopener noreferrer';
          label.append(room);
          videoPanel.append(
            el('summary', 'Teleconsulta com Google Meet'),
            create,
            el(
              'p',
              'Crie uma sala exclusiva e habilite a admissão pelo profissional. O endereço fica disponível 15 minutos antes do início.',
            ),
            label,
            button('Gerar convite de teleconsulta', () => invitation('video')),
          );
          actions.append(videoPanel);
        } else
          actions.append(
            offers,
            button('Gerar link de confirmação', () => invitation('issue')),
          );
        actions.append(
          button('Revogar link', () => invitation('revoke')),
          output,
        );
      }
      if (key === 'records' && has(key, 'write'))
        actions.append(
          button('Adicionar adendo', () =>
            openEditor(undefined, { patientId: data.patientId, amendmentOf: record.id }),
          ),
        );
      if (key === 'patients' && me.owner)
        actions.append(
          button('Portal do paciente', () => patientAccess(edit, record)),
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
    filterItems();
    if (!scanning) showMore();
  }
  function showMore() {
    if (cursor && !list.querySelector('.more')) {
      const more = button('Carregar registros anteriores', async () => {
        more.disabled = true;
        scan.disabled = true;
        try {
          await load(cursor);
        } catch (error) {
          more.disabled = false;
          if (error.status === 403) await openSection();
          else report(feedback, error.message, true);
        } finally {
          scan.disabled = false;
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
function tissForm(target, record, name) {
  const panel = el('section');
  target.replaceChildren(panel);
  panel.append(
    el('h2', 'Guia de consulta · TISS 4.03.00'),
    el(
      'p',
      [name, record.data.description, money.format(record.data.amount / 100)]
        .filter(Boolean)
        .join(' · '),
    ),
    el(
      'p',
      'Confira o beneficiário e use os códigos da tabela da operadora. O lote contém uma consulta. O download não transmite o arquivo.',
    ),
  );
  const fields = {
    registroANS: 'Registro ANS (6 dígitos)',
    codigoPrestadorNaOperadora: 'Prestador na operadora',
    CNES: 'CNES (7 dígitos)',
    numeroLote: 'Lote',
    sequencialTransacao: 'Sequencial da transação',
    numeroGuiaPrestador: 'Guia do prestador',
    numeroCarteira: 'Carteira do beneficiário',
    atendimentoRN: 'Atendimento a recém-nascido (S ou N)',
    conselhoProfissional: 'Código do conselho',
    numeroConselhoProfissional: 'Registro profissional',
    UF: 'Código da UF',
    CBOS: 'Código de ocupação',
    indicacaoAcidente: 'Indicador de acidente (0, 1, 2 ou 9)',
    regimeAtendimento: 'Regime (01 a 05)',
    dataAtendimento: 'Data da consulta',
    tipoConsulta: 'Tipo de consulta (1 a 4)',
    codigoTabela: 'Tabela',
    codigoProcedimento: 'Procedimento',
  };
  form(
    panel,
    Object.entries(fields).map(([key, label]) => ({
      key,
      label,
      required: true,
      type: key === 'dataAtendimento' ? 'date' : 'text',
    })),
    {},
    'Gerar XML para conferência',
    async (values, message) => {
      const result = await request('billing/' + record.id + '/tiss', 'POST', {
        ...values,
        version: record.version,
      });
      const link = el('a');
      link.download = 'consulta-tiss.xml';
      link.href = URL.createObjectURL(new Blob([result.xml], { type: 'application/xml' }));
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      report(message, 'Confira o XML no validador da operadora. SHA-256 · ' + result.sha256);
    },
  );
  panel.append(button('Fechar guia', () => panel.remove()));
  panel.scrollIntoView();
}
async function patientAccess(target, patient) {
  const panel = el('section'),
    feedback = status();
  target.replaceChildren(panel);
  panel.append(el('h2', patient.data.name), feedback);
  async function run(action, text) {
    try {
      if (
        ['issue', 'revoke'].includes(action) &&
        !confirm(
          'Confirme a identidade de ' + patient.data.name + '. O acesso anterior será encerrado.',
        )
      )
        return;
      const d = await request('patients/' + patient.id + '/portal', 'POST', { action, text });
      panel.replaceChildren(el('h2', 'Portal · ' + patient.data.name), feedback);
      if (d.activation) {
        panel.append(
          el(
            'p',
            'Envie o endereço e o identificador por um canal verificado. Entregue o código por outro canal. Ele vale por 24 horas e aparece uma única vez.',
          ),
          el('p', location.origin + '/clinic/paciente'),
          el('p', 'Identificador · ' + d.account),
          el('p', 'Código · ' + d.activation),
          button('Ocultar código', () => run('view')),
        );
        setTimeout(() => {
          if (panel.isConnected && panel.textContent.includes(d.activation))
            panel.replaceChildren();
        }, 120000);
        return;
      }
      panel.append(
        el('p', d.active ? 'Conta ativa' : d.account ? 'Aguardando ativação' : 'Sem acesso'),
        button(d.account ? 'Reemitir acesso' : 'Ativar portal', () => run('issue')),
      );
      if (d.account) panel.append(button('Revogar acesso', () => run('revoke')));
      if (d.active) {
        const msg = el('textarea');
        msg.maxLength = 1500;
        msg.setAttribute('aria-label', 'Resposta ao paciente');
        panel.append(
          msg,
          button('Responder ao paciente', () => run('reply', msg.value)),
          button('Atualizar mensagens', () => run('view')),
        );
      }
      for (const m of d.messages ?? [])
        panel.append(
          el(
            'p',
            (m.team ? 'Equipe' : 'Paciente') +
              ' · ' +
              datetime.format(new Date(m.at)) +
              ' · ' +
              m.text,
          ),
        );
    } catch (e) {
      report(feedback, e.message, true);
    }
  }
  await run('view');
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
  const scopeLabel = (linked) =>
    linked ? 'Pacientes vinculados' : 'Toda a clínica, com vínculo obrigatório no prontuário';
  const accountLabel = (counts) =>
    'Ativas · ' +
    counts.active +
    '  /  Aguardando ativação · ' +
    counts.pending +
    '  /  Inativas · ' +
    counts.inactive;
  function changes(previous, current, renamed) {
    const list = el('ul', undefined, 'role-diff');
    if (renamed) list.append(el('li', 'Nome do cargo alterado'));
    if (!previous || previous.linkedPatientsOnly !== current.linkedPatientsOnly)
      list.append(
        el(
          'li',
          'Escopo · ' +
            (previous ? scopeLabel(previous.linkedPatientsOnly) + ' → ' : '') +
            scopeLabel(current.linkedPatientsOnly),
        ),
      );
    for (const [key, label] of Object.entries(roleLabels)) {
      const from = previous?.permissions[key] ?? 'none';
      const to = current.permissions[key] ?? 'none';
      if (from !== to)
        list.append(el('li', label + ' · ' + accessLabels[from] + ' → ' + accessLabels[to]));
    }
    if (
      (previous?.permissions.mfaPolicy ?? 'optional') !==
      (current.permissions.mfaPolicy ?? 'optional')
    )
      list.append(
        el(
          'li',
          current.permissions.mfaPolicy === 'required'
            ? 'Segundo fator obrigatório'
            : 'Segundo fator opcional',
        ),
      );
    if (!list.childElementCount) list.append(el('li', 'Nenhuma alteração de acesso ou nome.'));
    return list;
  }
  function failRole(error) {
    if ([401, 403].includes(error.status)) {
      area.replaceChildren(el('p', 'Acesso à gestão de cargos encerrado. Reabra o módulo.'));
      return;
    }
    report(feedback, error.message, true);
  }
  async function roleHistory(role) {
    const panel = el('section', undefined, 'card stack');
    const entries = el('div', undefined, 'items');
    const more = el('div');
    panel.append(
      el('h2', 'Histórico · ' + role.name),
      el(
        'small',
        'Gravações ainda disponíveis na auditoria da clínica. O autor aparece com o nome atual.',
      ),
      button('Fechar', () => panel.remove()),
      entries,
      more,
    );
    editorArea.replaceChildren(panel);
    panel.querySelector('button').focus();
    async function page(before) {
      more.replaceChildren(el('p', 'Consultando histórico…'));
      try {
        const response = await request(
          'roles/' + role.id + '/history' + (before ? '?before=' + encodeURIComponent(before) : ''),
        );
        if (!panel.isConnected) return;
        for (const row of response.items) {
          const entry = el('article', undefined, 'role-summary');
          const change = row.change;
          entry.append(
            el(
              'strong',
              (change ? 'Versão ' + change.version + ' · ' : '') +
                new Date(row.createdAt).toLocaleString('pt-BR'),
            ),
            el('p', 'Autor · ' + (row.staffName ?? row.staffId ?? 'Sem identificação')),
          );
          if (change)
            entry.append(
              el('p', accountLabel(change.accounts)),
              changes(change.previous, change.current, change.renamed),
            );
          else entry.append(el('p', 'Registro anterior ao detalhamento das permissões.'));
          entries.append(entry);
        }
        if (!entries.childElementCount) entries.append(el('p', 'Sem gravações disponíveis.'));
        more.replaceChildren();
        if (response.next)
          more.append(button('Carregar versões anteriores', () => page(response.next)));
      } catch (error) {
        if (!panel.isConnected) return;
        more.replaceChildren(button('Tentar novamente', () => page(before)));
        failRole(error);
      }
    }
    await page();
  }
  async function editRole(role) {
    const panel = el('section', undefined, 'card stack');
    panel.append(el('h2', role ? 'Editar cargo' : 'Criar cargo'));
    panel.append(button('Fechar', () => panel.remove()));
    editorArea.replaceChildren(panel);
    panel.querySelector('button').focus();
    let impact;
    if (role) {
      const notice = el('p', 'Conferindo contas do cargo…');
      panel.append(notice);
      try {
        impact = await request('roles/' + role.id + '/impact');
        if (!panel.isConnected) return;
        if (impact.version !== role.version) {
          notice.textContent = 'O cargo mudou desde a abertura da equipe.';
          panel.append(button('Atualizar equipe', refresh));
          return;
        }
        notice.textContent = accountLabel(impact.accounts);
        if (impact.staff.length) {
          const details = el('details');
          details.append(el('summary', 'Ver contas deste cargo'));
          for (const person of impact.staff)
            details.append(
              el(
                'p',
                person.name +
                  ' · ' +
                  person.username +
                  ' · ' +
                  (!person.active ? 'Inativa' : person.pending ? 'Aguardando ativação' : 'Ativa'),
              ),
            );
          panel.append(details);
        }
      } catch (error) {
        if (panel.isConnected) {
          panel.remove();
          failRole(error);
        }
        return;
      }
    }
    const specs = [
      field('name', 'Nome do cargo'),
      ...Object.entries(roleLabels).map(([key, name]) =>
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
      field('mfaPolicy', 'Verificação em duas etapas', 'select', true, [
        ['optional', 'Opcional'],
        ['required', 'Obrigatória para acessar os módulos'],
      ]),
      field('scope', 'Escopo de pacientes', 'select', true, [
        ['linked', 'Pacientes vinculados'],
        ['all', 'Toda a clínica (prontuário exige vínculo)'],
      ]),
    ];
    const node = form(
      panel,
      specs,
      {
        name: role?.name ?? '',
        careReports: 'none',
        research: 'none',
        ...role?.permissions,
        scope: role?.linkedPatientsOnly === false ? 'all' : 'linked',
      },
      'Salvar cargo',
      async (values) => {
        const { name, scope, ...access } = values;
        if (access.reception === 'none') delete access.reception;
        if (access.mfaPolicy === 'optional') delete access.mfaPolicy;
        try {
          await request('roles' + (role ? '/' + role.id : ''), role ? 'PUT' : 'POST', {
            name,
            permissions: access,
            linkedPatientsOnly: scope === 'linked',
            ...(role ? { version: role.version, expectedMembership: impact.membership } : {}),
          });
        } catch (error) {
          if ([401, 403].includes(error.status)) {
            failRole(error);
            return;
          }
          if (error.status === 409 && !panel.querySelector('.refresh-role')) {
            const reload = button('Atualizar equipe', refresh);
            reload.classList.add('refresh-role');
            panel.append(reload);
          }
          throw error;
        }
        if (!panel.isConnected) return;
        await refresh();
      },
    );
    const preview = el('section', undefined, 'role-summary');
    preview.setAttribute('aria-live', 'polite');
    node.firstChild.after(preview);
    function update() {
      const { name, scope, ...permissions } = Object.fromEntries(new FormData(node));
      preview.replaceChildren(
        el('strong', role ? 'Alterações para todas as contas deste cargo' : 'Acesso do novo cargo'),
        changes(
          role,
          { permissions, linkedPatientsOnly: scope === 'linked' },
          Boolean(role && role.name !== name.trim()),
        ),
      );
      if (permissions.research !== 'none')
        preview.append(
          el(
            'p',
            'Pesquisa abrange protocolos da clínica inteira, independentemente dos vínculos.',
          ),
        );
      if (permissions.records !== 'none' && permissions.patients === 'none')
        preview.append(
          el('p', 'O seletor de pacientes do prontuário requer leitura de Pacientes.'),
        );
      if (
        permissions.careReports !== 'none' &&
        (permissions.patients === 'none' ||
          permissions.records === 'none' ||
          (permissions.careReports === 'write' && permissions.records !== 'write'))
      )
        preview.append(
          el(
            'p',
            'Relatórios clínicos exigem leitura de Pacientes e o mesmo nível ou superior em Prontuários.',
          ),
        );
      if (scope === 'all')
        preview.append(
          el(
            'p',
            'O escopo geral pode expor dados administrativos de pacientes sem vínculo, conforme os módulos liberados.',
          ),
        );
    }
    node.addEventListener('input', update);
    node.addEventListener('change', update);
    update();
    node.elements.namedItem('name').focus();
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
              'Confira a identidade de cada autor e responsável e cadastre os mesmos nomes de usuário do desktop. A cópia v3 inclui resumos, medidas, pendências e consentimentos com suas revogações. No computador de origem, abra Configurações → Clínica Multi-PC e informe este endereço e o código. Validade de 30 minutos.',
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
          .filter(([key, mode]) => key !== 'mfaPolicy' && mode !== 'none')
          .map(([key, mode]) => roleLabels[key] + ' · ' + accessLabels[mode])
          .join(' / ') || 'Sem módulos liberados',
      ),
    );
    if (role.permissions.mfaPolicy === 'required')
      card.append(el('strong', 'Segundo fator obrigatório'));
    card.append(el('small', scopeLabel(role.linkedPatientsOnly)));
    if (me.owner) {
      const actions = el('div', undefined, 'actions');
      actions.append(
        button('Editar cargo', () => editRole(role)),
        button('Histórico de permissões', () => roleHistory(role)),
      );
      card.append(actions);
    }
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
    if (person.discipline)
      card.append(
        el(
          'p',
          [person.discipline, person.registration, person.specialty].filter(Boolean).join(' · '),
        ),
      );
    if (me.owner) {
      const details = el('details');
      details.append(
        el('summary', 'Identificação profissional'),
        el('small', 'Para Enfermagem, confira a categoria e o registro no Coren antes de salvar.'),
      );
      form(
        details,
        [
          field('discipline', 'Área de atuação', 'select', true, [
            ['', 'Selecione'],
            ...disciplines
              .filter((name) => name !== 'Enfermagem' || person.discipline === 'Enfermagem')
              .map((name) => [
                name,
                name === 'Enfermagem' ? 'Enfermagem (categoria pendente)' : name,
              ]),
          ]),
          field('registration', 'Conselho, UF e número ou qualificação de origem'),
          field('specialty', 'Especialidade e RQE, quando aplicável', 'text', false),
        ],
        {
          discipline: person.discipline || '',
          registration: person.registration || '',
          specialty: person.specialty || '',
        },
        'Salvar identificação',
        async (values) => {
          await request('team/' + person.id + '/profile', 'PUT', values);
          await refresh();
        },
      );
      card.append(details);
      card.append(
        button('Encerrar todas as sessões', async () => {
          try {
            const { revoked } = await request('team/' + person.id + '/revoke', 'POST');
            if (person.id === me.id) showLogin('Sessões encerradas.');
            else report(feedback, revoked + ' sessão(ões) encerrada(s).');
          } catch (error) {
            report(feedback, error.message, true);
          }
        }),
      );
    }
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
async function auditPage(area) {
  const overview = el('section', undefined, 'stack');
  overview.setAttribute('aria-label', 'Resumo dos eventos carregados');
  const loaded = new Map();
  function summarize() {
    const cards = el('div', undefined, 'ops-summary');
    const events = [...loaded.values()];
    const exported = (e) => e.result === 'success' && /export|download/i.test(e.action);
    for (const [title, total] of [
      ['Eventos carregados', events.length],
      ['Acessos negados', events.filter((e) => e.result === 'denied').length],
      ['Falhas', events.filter((e) => e.result === 'failure').length],
      ['Exportações e downloads', events.filter(exported).length],
    ]) {
      const card = el('div', undefined, 'card');
      card.append(el('p', title), el('strong', String(total)));
      cards.append(card);
    }
    overview.replaceChildren(
      cards,
      el(
        'small',
        'Resumo dos resultados carregados com os filtros atuais. Sinalização para revisão a partir de cinco negativas ou dez exportações e downloads do mesmo usuário em dez minutos.',
      ),
    );
    for (const [label, limit, match] of [
      ['negativas', 5, (e) => e.result === 'denied'],
      ['exportações e downloads', 10, exported],
    ]) {
      const windows = new Map();
      for (const e of events
        .filter(match)
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))) {
        if (!e.staffId) continue;
        const times = windows.get(e.staffId) ?? [];
        const at = Date.parse(e.createdAt);
        times.push(at);
        while (times[0] < at - 600000) times.shift();
        windows.set(e.staffId, times);
        if (times.length >= limit) {
          overview.append(
            el(
              'p',
              'Revisar ' +
                label +
                ' · ' +
                (e.staffName || e.staffId) +
                ' · ' +
                datetime.format(new Date(at)),
              'ops-alert',
            ),
          );
          break;
        }
      }
    }
  }
  const results = { success: 'Sucesso', denied: 'Acesso negado', failure: 'Falha' };
  const filter = makeInput(
    field('result', 'Resultado', 'select', false, [['', 'Todos'], ...Object.entries(results)]),
    '',
  );
  const list = el('div', undefined, 'stack');
  const feedback = status();
  const select = filter.querySelector('select');
  const more = button('Carregar mais', () => load(cursor));
  const selection = el('div', undefined, 'toolbar');
  const validReference = /^(?:import-[a-f0-9]{32}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i;
  const search = el('form', undefined, 'toolbar');
  const reference = makeInput(
    field('resourceId', 'Referência do recurso ou da migração', 'text', false),
    '',
  );
  const input = reference.querySelector('input');
  input.autocomplete = 'off';
  const submit = el('button', 'Buscar referência');
  submit.type = 'submit';
  const patient = makeInput(field('patientId', 'Identificador do paciente', 'text', false), '');
  const staff = makeInput(field('staffId', 'Identificador do usuário', 'text', false), '');
  const patientInput = patient.querySelector('input');
  const staffInput = staff.querySelector('input');
  patientInput.autocomplete = staffInput.autocomplete = 'off';
  let patientId = '',
    staffId = '';
  const reset = button('Limpar filtros', () => {
    patientInput.value = staffInput.value = patientId = staffId = select.value = '';
    return focusResource(undefined);
  });
  search.append(patient, staff, reference, submit, reset);
  search.onsubmit = (event) => {
    event.preventDefault();
    if (select.disabled) return;
    const value = input.value.trim().toLowerCase();
    if (value && !validReference.test(value)) {
      report(feedback, 'Use o identificador do recurso ou a referência da migração.', true);
      return;
    }
    const ids = [patientInput.value, staffInput.value].map((s) => s.trim().toLowerCase());
    if (ids.some((v) => v && (!validReference.test(v) || v.startsWith('import-')))) {
      report(feedback, 'Use apenas identificadores UUID de paciente ou de usuário.', true);
      return;
    }
    [patientId, staffId] = ids;
    void focusResource(value || undefined);
  };
  let resourceId;
  function focusResource(id) {
    input.value = id ?? '';
    resourceId = id;
    selection.replaceChildren();
    if (patientId) selection.append(el('span', 'Paciente · ' + patientId));
    if (staffId) selection.append(el('span', 'Usuário · ' + staffId));
    if (id)
      selection.append(
        el('span', 'Referência · ' + id),
        button('Mostrar todos os recursos', () => focusResource(undefined)),
      );
    return load();
  }
  let cursor;
  async function load(before) {
    if (select.disabled) return;
    patientInput.disabled =
      staffInput.disabled =
      input.disabled =
      select.disabled =
      more.disabled =
        true;
    for (const control of area.querySelectorAll('button')) control.disabled = true;
    report(feedback, '');
    if (!before) {
      cursor = undefined;
      more.hidden = true;
      list.replaceChildren();
      loaded.clear();
      overview.replaceChildren();
    }
    try {
      const params = new URLSearchParams();
      if (before) params.set('before', before);
      if (patientId) params.set('patientId', patientId);
      if (staffId) params.set('staffId', staffId);
      if (resourceId) params.set('resourceId', resourceId);
      if (select.value) params.set('result', select.value);
      const { items, next } = await request('audit?' + params);
      for (const e of items) loaded.set(e.id, e);
      summarize();
      for (const event of items) {
        const card = el('article', undefined, 'card item');
        card.append(
          el('h2', results[event.result] + ' · ' + event.action),
          el('small', datetime.format(new Date(event.createdAt)) + ' · Evento ' + event.id),
          el(
            'p',
            'Usuário · ' +
              ([event.staffName, event.staffId].filter(Boolean).join(' · ') || 'Não identificado'),
          ),
          el('p', [event.resource, event.resourceId].filter(Boolean).join(' · ')),
        );
        if (!resourceId && validReference.test(event.resourceId))
          card.append(
            button('Ver eventos desta referência', () => focusResource(event.resourceId)),
          );
        list.append(card);
      }
      if (!list.childElementCount) report(feedback, 'Nenhum evento encontrado.');
      cursor = next;
      more.hidden = !cursor;
    } catch (error) {
      report(feedback, error.message, true);
    } finally {
      for (const control of area.querySelectorAll('button')) control.disabled = false;
      patientInput.disabled =
        staffInput.disabled =
        input.disabled =
        select.disabled =
        more.disabled =
          false;
    }
  }
  select.addEventListener('change', () => load());
  area.append(
    el(
      'p',
      'Copie o identificador em Pacientes. Uma listagem indica dados retornados pelo sistema. Eventos antigos sem referência ao paciente podem não aparecer.',
    ),
    filter,
    search,
    selection,
    overview,
    feedback,
    list,
    more,
  );
  await load();
}

function securityPage(area) {
  const enabled = me.mfaEnabled;
  const panel = el('section', undefined, 'card stack');
  area.append(panel);
  panel.append(
    el('h2', enabled ? 'Verificação em duas etapas ativa' : 'Ativar verificação em duas etapas'),
    el(
      'p',
      'Use um aplicativo autenticador com códigos temporários. Ao confirmar uma mudança, todas as sessões da conta serão encerradas e códigos de importação pendentes serão cancelados.',
    ),
    el(
      'p',
      enabled
        ? 'Para trocar o aplicativo ou obter novos códigos de recuperação, confirme sua senha e um código ainda não usado. A configuração anterior vale até você confirmar a nova chave.'
        : 'Abra o autenticador e escolha a opção de inserir uma chave manualmente.',
    ),
  );
  const inputs = [field('password', 'Senha atual', 'password')];
  if (enabled) inputs.push(field('factor', 'Código atual ou de recuperação', 'password'));
  function accountForm(disable) {
    const node = form(
      panel,
      inputs,
      {},
      disable
        ? 'Confirmar desativação'
        : enabled
          ? 'Trocar autenticador'
          : 'Configurar autenticador',
      async (input) => {
        let result;
        try {
          result = await request(disable ? 'mfa/disable' : 'mfa/start', 'POST', input);
        } finally {
          node.reset();
        }
        if (!panel.isConnected) return;
        if (disable) {
          showLogin('Verificação desativada. Entre novamente.');
          return;
        }
        const key = el('code', result.secret);
        panel.replaceChildren(
          el('h2', 'Adicionar conta Healthly'),
          el('p', 'Chave para ' + me.name + ' · ' + me.clinicName),
          key,
          el(
            'p',
            'Selecione TOTP por tempo, SHA-1, 6 dígitos e intervalo de 30 segundos. Confirme em até 10 minutos. Guarde a chave em sigilo.',
          ),
        );
        const confirm = form(
          panel,
          [field('code', 'Código do novo autenticador', 'text')],
          {},
          'Confirmar ativação',
          async (data) => {
            const { recoveryCodes } = await request('mfa/confirm', 'POST', data);
            if (!panel.isConnected) return;
            clearSession();
            arm(Date.now() + 900000);
            const receipt = el('section', undefined, 'card stack');
            receipt.append(
              el('h1', 'Verificação ativada'),
              el(
                'p',
                'Guarde estes oito códigos em local seguro, separado do autenticador. Eles só aparecem agora. Cada código substitui o segundo fator uma única vez, junto com a senha.',
              ),
            );
            for (const value of recoveryCodes) receipt.append(el('code', value));
            receipt.append(
              button('Guardei os códigos. Voltar ao login', () =>
                showLogin('Aguarde o próximo código do autenticador para entrar.'),
              ),
            );
            app.replaceChildren(receipt);
          },
        );
        confirm.elements.code.pattern = '[0-9]{6}';
        confirm.elements.code.inputMode = 'numeric';
        confirm.elements.code.autocomplete = 'one-time-code';
        confirm.elements.code.focus();
        panel.append(button('Voltar à segurança', () => openSection('security')));
      },
    );
    node.elements.password.autocomplete = 'current-password';
    if (enabled) node.elements.factor.autocomplete = 'one-time-code';
  }
  accountForm(false);
  if (me.permissions.mfaPolicy === 'required')
    panel.prepend(el('p', 'Seu cargo exige verificação em duas etapas.'));
  if (enabled && me.permissions.mfaPolicy !== 'required')
    panel.append(
      button('Desativar verificação em duas etapas', () => {
        panel.replaceChildren(
          el('h2', 'Desativar verificação em duas etapas'),
          el(
            'p',
            'Sua conta ficará protegida somente pela senha. Os códigos de recuperação serão invalidados.',
          ),
        );
        accountForm(true);
        panel.append(button('Cancelar', () => openSection('security')));
      }),
    );
}

function moduleGuide(key, restricted) {
  const guide = {
    operations: [
      'Organize o trabalho da clínica',
      'Selecione uma área e escolha a atividade. Use o histórico para conferir alterações.',
      'Confira os pedidos de privacidade e responda diretamente ao solicitante.',
    ],
    patients: [
      'Localize a pessoa pelo nome',
      'Confira a identidade e os vínculos profissionais.',
      'Só crie um cadastro depois de verificar se a pessoa já está na lista.',
    ],
    schedule: [
      'Confira os horários da equipe',
      'Verifique o profissional, o paciente e a situação do atendimento.',
      'Confira o dia e o horário antes de salvar uma alteração.',
    ],
    records: restricted
      ? [
          'Consulte suas anotações individuais',
          'Confirme o paciente selecionado. Esta área é restrita ao autor.',
          'Registre no prontuário compartilhado as informações necessárias à equipe.',
        ]
      : [
          'Selecione o paciente vinculado',
          'Confira o resumo clínico e leia as evoluções recentes.',
          'Escolha o modelo da sua área. Revise a prévia e use um adendo para complementar um registro salvo.',
        ],
    billing: [
      'Confira os lançamentos',
      'Compare os valores com os atendimentos correspondentes.',
      'Verifique o valor e o paciente antes de lançar uma cobrança.',
    ],
    payments: [
      'Confira os valores recebidos',
      'Compare a data e o valor com o comprovante.',
      'Confira se o recebimento já consta na lista antes de registrá-lo.',
    ],
    documents: [
      'Identifique o documento',
      'Confira o paciente, a finalidade e a data.',
      'Revise o conteúdo e o destinatário antes de compartilhar.',
    ],
    reports: [
      'Escolha o período de análise',
      'Confira o intervalo e os totais exibidos. Os totais gerais incluem todos os períodos.',
    ],
    research: [
      'Consulte os protocolos',
      'Abra a agenda de conferências e verifique as próximas datas.',
      'Registre a decisão externa e confira a próxima revisão.',
    ],
    team: [
      'Confira os cargos da clínica',
      'Compare as permissões de cada módulo com as tarefas da equipe.',
      'Defina os acessos do cargo antes de convidar uma pessoa. Confira os vínculos clínicos separadamente.',
    ],
    audit: ['Localize o evento', 'Compare a data, o responsável e a ação registrada.'],
    security: [
      'Proteja sua conta',
      'Confira a situação do autenticador. Guarde os códigos de recuperação em local seguro.',
    ],
  }[key];
  const details = el('details', undefined, 'module-guide');
  const summary = el('summary');
  const editable = key !== 'security' && has(key, 'write') && !!guide[2];
  summary.append(el('strong', guide[0]), el('span', 'Ver orientações'));
  const list = el('ol');
  list.append(el('li', guide[1]));
  if (editable) list.append(el('li', guide[2]));
  if (!editable && key !== 'security')
    list.append(el('li', 'Neste módulo, seu acesso é de consulta.'));
  details.append(summary, list);
  details.addEventListener('toggle', () => {
    summary.lastChild.textContent = details.open ? 'Recolher' : 'Ver orientações';
  });
  return details;
}

async function openSection(key, patientId, restricted = false) {
  const view = ++revision;
  try {
    const profile = await request('me');
    if (view !== revision) return;
    me = profile;
    if (me.permissions.mfaPolicy === 'required' && !me.mfaEnabled) key = 'security';
    if (key !== 'security' && (!key || !has(key)))
      key = Object.keys(labels).find((section) => has(section));
    const header = el('header', undefined, 'app-header');
    const brand = el('div', undefined, 'identity');
    brand.append(
      el('strong', me.clinicName),
      el('span', me.name + ' · ' + (me.roleName ?? 'Titular')),
    );
    header.append(
      el('div', 'Healthly', 'wordmark'),
      brand,
      button('Segurança da conta', () => openSection('security')),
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
      link.dataset.module = section;
      link.prepend(navIcon(section));
      if (section === 'operations' && !me.owner) link.lastChild.textContent = 'Recepção';
      if (section === key) link.setAttribute('aria-current', 'page');
      nav.append(link);
    }
    if (key && key !== 'security') recent = [key, ...recent.filter((x) => x !== key)].slice(0, 4);
    const toggleNav = button('', () => {
      compactNav = !compactNav;
      applyNav();
    });
    nav.id = 'modules';
    toggleNav.setAttribute('aria-controls', nav.id);
    function applyNav() {
      toggleNav.textContent = compactNav ? 'Mostrar menu' : 'Recolher menu';
      toggleNav.setAttribute('aria-expanded', String(!compactNav));
      nav.hidden = compactNav;
      shell.classList.toggle('collapsed', compactNav);
    }
    applyNav();
    header.insertBefore(toggleNav, brand.nextSibling);
    const finder = el('dialog', undefined, 'hl-finder');
    const search = el('input');
    search.placeholder = 'Buscar módulo';
    search.setAttribute('aria-label', 'Buscar módulo');
    const results = el('div', undefined, 'stack');
    function filterModules() {
      results.replaceChildren();
      const normalize = (s) =>
        s
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim();
      const links = new Map(
        [...nav.querySelectorAll('button')].map((link) => [link.dataset.module, link]),
      );
      const groups = search.value.trim()
        ? [['Resultados', links.keys()]]
        : [
            ['Favoritos', favorites],
            ['Recentes', recent],
            ['Módulos', links.keys()],
          ];
      for (const [name, keys] of groups) {
        let first = true;
        for (const id of keys) {
          const link = links.get(id);
          if (!link || !normalize(link.textContent).includes(normalize(search.value))) continue;
          links.delete(id);
          if (first) results.append(el('h3', name));
          first = false;
          const row = el('div', undefined, 'quick-link');
          const favorite = button(favorites.has(id) ? '★' : '☆', () => {
            if (favorites.has(id)) favorites.delete(id);
            else favorites.add(id);
            filterModules();
            results.querySelector('[data-pin="' + id + '"]')?.focus();
          });
          favorite.setAttribute('aria-label', 'Favoritar ' + link.textContent);
          favorite.setAttribute('aria-pressed', String(favorites.has(id)));
          favorite.dataset.pin = id;
          row.append(
            button(link.textContent, () => {
              finder.close();
              link.click();
            }),
            favorite,
          );
          results.append(row);
        }
      }
      if (!results.childElementCount) results.append(el('p', 'Nenhum módulo encontrado.'));
    }
    search.oninput = filterModules;
    search.onkeydown = (e) => {
      if (e.key === 'Enter') results.querySelector('button')?.click();
    };
    finder.append(
      el('h2', 'Ir para'),
      el('p', 'Use a estrela para destacar módulos durante esta sessão.'),
      search,
      results,
      button('Fechar busca', () => finder.close()),
    );
    finder.setAttribute('aria-label', 'Ir para módulo');
    function find() {
      search.value = '';
      filterModules();
      finder.showModal();
      search.focus();
    }
    header.insertBefore(button('Buscar · Ctrl K', find), brand.nextSibling);
    header.append(finder);
    const area = el('section', undefined, 'content');
    const toolbar = el('div', undefined, 'toolbar');
    toolbar.append(
      el('h1', key === 'security' ? 'Segurança da conta' : (labels[key] ?? 'Acesso à clínica')),
    );
    const feedback = status();
    area.append(toolbar);
    if (key) area.append(moduleGuide(key, restricted && !!patientId && has('patients')));
    area.append(feedback);
    shell.append(nav, area);
    const skip = el('a', 'Pular para o conteúdo', 'skip');
    skip.href = '#workspace';
    area.id = 'workspace';
    area.tabIndex = -1;
    app.replaceChildren(skip, header, shell);
    app.onkeydown = (e) => {
      if (finder.isConnected && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!finder.open) find();
      }
    };
    if (view > 1) area.focus();
    try {
      if (!key) area.append(el('p', 'Seu cargo ainda não tem acesso aos módulos.'));
      else if (key === 'security') securityPage(area);
      else if (key === 'team') await teamPage(area);
      else if (key === 'operations')
        await operationsPage(area, {
          owner: me.owner,
          canWrite: has('operations', 'write'),
          el,
          button,
          form,
          request,
          directory,
          field,
        });
      else if (key === 'audit') await auditPage(area);
      else if (key === 'research')
        await researchBoard(area, {
          request,
          canWrite: has('research', 'write'),
          form,
          el,
          field,
          button,
          localDate,
          report,
          feedback,
        });
      else if (key === 'reports') {
        if (has('schedule')) {
          const target = el('section');
          area.append(target);
          attendanceReport(target, (query) =>
            request('reports/attendance?' + new URLSearchParams(query)),
          );
        }
        area.append(el('h2', 'Totais de cadastros em todos os períodos'));
        for (const { module, count } of await request('reports')) {
          const card = el('article', undefined, 'card item');
          card.append(el('h2', labels[module]), el('p', String(count)));
          area.append(card);
        }
      } else
        await recordsPage(
          area,
          key,
          patientId,
          restricted && key === 'records' && has('patients') && Boolean(patientId),
        );
    } catch (error) {
      report(feedback, error.message, true);
    }
  } catch (error) {
    if (view === revision)
      showLogin(error.status === 401 ? '' : 'Não foi possível conectar à clínica.');
  }
}

window.addEventListener('pagehide', () => {
  clearSession();
  app.replaceChildren();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) void openSection();
});
void openSection();
