const login = document.querySelector('#login'),
  info = document.querySelector('#info'),
  nav = document.querySelector('nav'),
  view = document.querySelector('#view');
let session,
  timer,
  revision = 0;
const node = (tag, text) => {
  const n = document.createElement(tag);
  n.textContent = text ?? '';
  return n;
};
function reset() {
  revision++;
  clearTimeout(timer);
  session = undefined;
  login.hidden = false;
  login.reset();
  nav.replaceChildren();
  view.replaceChildren();
  info.textContent = '';
}
function button(label, fn) {
  const b = node('button', label);
  b.type = 'button';
  b.onclick = async () => {
    b.disabled = true;
    info.textContent = '';
    try {
      await fn();
    } catch (e) {
      info.textContent = e.message;
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
const date = (v) => new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const money = (v) => (v / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
async function api(data, enter = false) {
  const current = session;
  const r = await fetch('api/patient/' + (enter ? 'login' : 'session'), {
    method: 'POST',
    cache: 'no-store',
    credentials: 'omit',
    headers: {
      'Content-Type': 'application/json',
      'X-Healthly-Clinic': '1',
      ...(current ? { Authorization: 'Bearer ' + current } : {}),
    },
    body: JSON.stringify(data),
  });
  const result = await r.json();
  if (session !== current) throw Error('Sessão alterada.');
  if (!r.ok) {
    if (r.status === 401 && !enter) reset();
    throw Error(
      r.status === 401
        ? 'Acesso inválido ou expirado. Entre novamente.'
        : result.message || 'Não foi possível concluir.',
    );
  }
  return result;
}
function card(title, detail) {
  const a = node('article');
  a.append(node('h2', title), node('p', detail));
  view.append(a);
  return a;
}
function reportText(doc) {
  const d = doc.draft,
    lines = [doc.patient, 'Destinatário · ' + d.recipient, 'Finalidade · ' + d.purpose, '', d.body];
  if (d.validity) lines.push('Validade · ' + d.validity);
  if (d.medical)
    lines.push(
      'Tratamento · ' + d.medical.therapy,
      'Prognóstico · ' + d.medical.prognosis,
      d.medical.diagnosis?.text,
      d.medical.contact,
      d.medical.address,
    );
  if (d.nutrition) {
    const plan = d.nutrition;
    lines.push(plan.energy, plan.consistency, plan.macros, plan.micros, plan.distribution);
    for (const meal of plan.meals)
      lines.push('', meal.name + ' · ' + meal.schedule, meal.portions, meal.alternatives);
  }
  lines.push('', d.place + ' · ' + date(doc.reviewedAt));
  return lines.filter((v) => v != null).join('\n');
}
function save(name, body) {
  const a = node('a');
  a.href = URL.createObjectURL(new Blob([body]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const sections = {
  home: 'Início',
  schedule: 'Agenda',
  billing: 'Cobranças',
  payments: 'Pagamentos',
  reports: 'Documentos',
  messages: 'Mensagens',
  privacy: 'Privacidade',
};
const labels = {
  scheduled: 'Agendado',
  confirmed: 'Confirmado',
  completed: 'Realizado',
  cancelled: 'Cancelado',
  no_show: 'Ausência',
  cash: 'Dinheiro',
  pix: 'Pix',
  card: 'Cartão',
  transfer: 'Transferência',
  other: 'Outro',
};
async function show(section, before) {
  const version = ++revision;
  if (!before) {
    view.replaceChildren(node('h1', sections[section]));
    nav.replaceChildren();
    for (const [key, title] of Object.entries(sections)) {
      const b = button(title, () => show(key));
      if (key === section) b.setAttribute('aria-current', 'page');
      nav.append(b);
    }
    nav.append(
      button('Sair', async () => {
        const out = api({ action: 'logout' });
        reset();
        await out.catch(() => {});
      }),
    );
  }
  if (['schedule', 'billing', 'payments'].includes(section)) {
    const data = await api({ action: 'history', section, before });
    if (version !== revision) return;
    view.querySelector('.more')?.remove();
    if (!data.items.length) view.append(node('p', 'Nenhum registro disponível.'));
    for (const i of data.items) {
      if (section === 'schedule') {
        const a = card(date(i.startsAt), i.professional + ' · ' + labels[i.status]);
        if (i.status === 'scheduled' && Date.parse(i.startsAt) > Date.now())
          a.append(
            button('Confirmar presença', async () => {
              await api({ action: 'confirm', id: i.id, version: i.version });
              await show(section);
            }),
          );
        if (['scheduled', 'confirmed'].includes(i.status) && Date.parse(i.startsAt) > Date.now())
          a.append(
            button('Pedir alteração', async () => {
              await show('messages');
              const t = view.querySelector('textarea');
              if (t) {
                t.value = 'Gostaria de alterar a consulta de ' + date(i.startsAt) + '. ';
                t.focus();
              }
            }),
          );
      } else if (section === 'billing')
        card(
          money(i.amount),
          'Vencimento ' +
            i.dueDate.split('-').reverse().join('/') +
            ' · ' +
            (i.status === 'cancelled'
              ? 'Cancelada'
              : 'Recebido ' + money(i.paid) + ' · Saldo ' + money(i.amount - i.paid)),
        );
      else card(money(i.amount), date(i.paidAt) + ' · ' + labels[i.method]);
    }
    if (data.next) {
      const b = button('Ver anteriores', () => show(section, data.next));
      b.className = 'more';
      view.append(b);
    }
    return;
  }
  if (section === 'privacy') {
    const result = await api({ action: 'requests' });
    if (version !== revision) return;
    if (result.policy)
      card(result.policy.title, result.policy.detail).append(
        node('p', 'Contato · ' + result.policy.contact),
      );
    if (result.policy)
      view.append(
        result.policy.seen
          ? node('p', 'Leitura registrada em ' + date(result.policy.seen))
          : button('Registrar leitura do aviso', async () => {
              await api({ action: 'acknowledge', id: result.policy.id });
              await show(section);
            }),
      );
    view.append(
      button('Baixar meus dados cadastrais', async () => {
        if (!confirm('O arquivo contém dados pessoais. Guarde-o em um dispositivo privado.'))
          return;
        const data = await api({ action: 'profileExport' });
        if (version === revision) save('cadastro-healthly.json', JSON.stringify(data, null, 2));
      }),
    );
    const types = {
      access: 'Cópia dos dados',
      correct: 'Correção de cadastro',
      export: 'Portabilidade',
      sharing: 'Informações sobre compartilhamento',
      withdraw: 'Revogação de consentimento',
      delete: 'Exclusão de dados',
    };
    const f = node('form'),
      type = node('select'),
      detail = node('textarea');
    type.setAttribute('aria-label', 'Tipo de pedido');
    for (const [value, label] of Object.entries(types)) {
      const o = node('option', label);
      o.value = value;
      type.append(o);
    }
    detail.required = true;
    detail.minLength = 2;
    detail.maxLength = 2000;
    detail.setAttribute('aria-label', 'Detalhes do pedido');
    const send = node('button', 'Enviar pedido');
    f.append(
      node('h2', 'Seus dados'),
      node(
        'p',
        'Escolha o pedido e descreva o que precisa. A equipe analisará sua solicitação. Não envie senhas ou documentos pessoais nesta mensagem.',
      ),
      type,
      detail,
      send,
    );
    f.onsubmit = async (e) => {
      e.preventDefault();
      send.disabled = true;
      try {
        const ticket = await api({ action: 'privacy', type: type.value, detail: detail.value });
        if (version === revision) {
          info.textContent = 'Pedido registrado · ' + ticket.id;
          await show(section);
        }
      } catch (err) {
        info.textContent = err.message;
      } finally {
        send.disabled = false;
      }
    };
    view.append(f);
    for (const r of result.requests.sort((a, b) => b.at.localeCompare(a.at))) {
      const a = card(types[r.title], r.detail);
      a.append(
        node(
          'p',
          { open: 'Recebido', start: 'Em análise', complete: 'Concluído', cancel: 'Encerrado' }[
            r.state
          ] +
            ' · ' +
            date(r.at),
        ),
        node('small', 'Protocolo · ' + r.id),
      );
      if (r.response) a.append(node('p', 'Resposta da clínica · ' + r.response));
    }
    return;
  }
  const d = await api({ action: 'home' });
  if (version !== revision) return;
  if (section === 'home') {
    card(d.name, [d.clinic, d.phone, d.email].filter(Boolean).join(' · ')).append(
      button('Solicitar correção do cadastro', () => show('messages')),
    );
    card('Próxima consulta', d.next ? date(d.next) : 'Sem horário futuro.').append(
      button('Consultar agenda', () => show('schedule')),
    );
    card('Documentos', d.reports.length + ' disponíveis').append(
      button('Abrir documentos', () => show('reports')),
    );
  } else if (section === 'reports') {
    if (!d.reports.length) view.append(node('p', 'Nenhum documento liberado pela equipe.'));
    for (const r of d.reports) {
      const a = card('Relatório assinado', date(r.at));
      a.append(
        button('Consultar e baixar', async () => {
          const f = await api({ action: 'download', id: r.id });
          if (version !== revision) return;
          const doc = JSON.parse(f.document);
          a.replaceChildren(
            node('h2', doc.draft.title),
            node('p', doc.author),
            node('pre', reportText(doc)),
            node('p', 'Impressão digital do certificado · ' + f.fingerprint),
            button('Baixar original', () => save('relatorio.json', f.document)),
            button('Baixar assinatura', () =>
              save(
                'relatorio.p7s',
                Uint8Array.from(atob(f.signature), (c) => c.charCodeAt(0)),
              ),
            ),
          );
        }),
      );
    }
  } else {
    const form = node('form'),
      t = node('textarea');
    t.required = true;
    t.maxLength = 1500;
    t.setAttribute('aria-label', 'Pedido à clínica');
    const send = node('button', 'Enviar à clínica');
    form.append(
      node(
        'p',
        'Solicite agendamento, mudança de horário ou correção cadastral. Aguarde a confirmação da clínica. Este canal não atende urgências.',
      ),
      t,
      send,
    );
    form.onsubmit = async (e) => {
      e.preventDefault();
      send.disabled = true;
      try {
        await api({ action: 'message', text: t.value });
        if (version === revision) await show(section);
      } catch (err) {
        info.textContent = err.message;
      } finally {
        send.disabled = false;
      }
    };
    view.append(form, node('p', 'Últimas 50 mensagens'));
    for (const m of d.messages) card((m.team ? 'Clínica' : 'Você') + ' · ' + date(m.at), m.text);
  }
}
login.onsubmit = async (e) => {
  e.preventDefault();
  const b = login.querySelector('button');
  b.disabled = true;
  info.textContent = '';
  try {
    const data = Object.fromEntries(new FormData(login));
    data.account = data.account.trim();
    if (!data.activation) delete data.activation;
    session = (await api(data, true)).session;
    login.reset();
    login.hidden = true;
    timer = setTimeout(() => {
      reset();
      info.textContent = 'Sessão encerrada por segurança.';
    }, 1200000);
    await show('home');
  } catch (err) {
    info.textContent = err.message;
  } finally {
    b.disabled = false;
  }
};
addEventListener('pagehide', reset);
