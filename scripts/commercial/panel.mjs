const money = (c) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(c / 100);
function receipt(i, today) {
  const labels = {
    disputed: 'Em disputa',
    refunded: 'Estorno total ou parcial',
    review: 'Conferir na Stripe',
  };
  if (labels[i.reconciliation]) return '<em>' + labels[i.reconciliation] + '</em>';
  return i.paid ? 'Recebida em ' + date(i.paid) : i.due < today ? '<em>Vencida</em>' : 'Em aberto';
}
const date = (d) => d.split('-').reverse().join('/');
function escape(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
export function panel(accounts, invoices, today = new Date().toISOString().slice(0, 10)) {
  const open = invoices.filter((i) => !i.paid);
  const overdue = open.filter((i) => i.due < today);
  const total = (items) => money(items.reduce((sum, item) => sum + item.cents, 0));
  const active = accounts.filter((a) => !a.stopped && a.start <= today);
  const month = today.slice(0, 7);
  const confirmed = invoices.filter(
    (i) => i.paid && i.paid <= today && (!i.reconciliation || i.reconciliation === 'verified'),
  );
  const pendingReview = invoices.filter((i) => i.reconciliation && i.reconciliation !== 'verified');
  const plans = [...new Set(active.map((a) => a.plan))].sort();
  const trend = Array.from({ length: 6 }, (_, index) => {
    const d = new Date(month + '-01T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + index - 5);
    const key = d.toISOString().slice(0, 7);
    const rows = confirmed.filter((i) => i.paid.startsWith(key));
    return { key, amount: rows.reduce((s, i) => s + i.cents, 0) };
  });
  const max = Math.max(1, ...trend.map((r) => r.amount));
  const metrics = [
    ['Assinaturas ativas', active.length],
    ['Previsto por mês', total(active)],
    ['A receber', total(open)],
    ['Em atraso', total(overdue)],
    ['Recebido no mês', total(confirmed.filter((i) => i.paid.startsWith(month)))],
    [
      'Novos contratos no mês',
      accounts.filter((a) => a.start.startsWith(month) && a.start <= today).length,
    ],
    [
      'Cancelamentos no mês',
      accounts.filter((a) => a.stopped?.startsWith(month) && a.stopped <= today).length,
    ],
    ['Faturas para revisão', pendingReview.length],
  ];
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
 <title>Healthly · Assinaturas</title><style>
 *{box-sizing:border-box}body{font:1rem/1.55 system-ui;background:#f4f6fb;color:#16254b;margin:auto;max-width:1100px;padding:clamp(14px,4vw,48px)}
 header{background:linear-gradient(110deg,#103349,#095b56);padding:24px;border-radius:20px;color:white}
 header b{color:#a4f4df}h1,p{margin:.3rem 0}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:12px;margin:20px 0}
 article,details{background:white;border:1px solid #dce3f0;border-radius:14px;padding:16px;overflow-wrap:anywhere}
 strong{font-size:1.45rem;display:block}details{margin-bottom:12px}summary{cursor:pointer;font-weight:700}
 li{padding:12px 0;border-bottom:1px solid #dce3f0}code{display:block}ul{list-style:none;padding:0}em{color:#ac2236}
 .trend{display:grid;grid-template-columns:minmax(5em,auto) 1fr auto;align-items:center;gap:12px;margin:.6em 0}.trend meter{width:100%;height:1.5rem;accent-color:#087563}
 </style><header><b>Healthly / Comercial</b><h1>Assinaturas</h1><p>Posição em ${date(today)} (UTC) · Atualize o relatório após registrar recebimentos.</p></header>
 <section>${metrics.map(([title, value]) => `<article>${title}<strong>${value}</strong></article>`).join('')}</section>
 <article><h2>Recebimentos confirmados</h2>
 <p>Últimos seis meses em reais. Exclui faturas com estorno, disputa ou revisão pendente. Valores brutos antes de taxas.</p>
 ${trend.map((r) => `<div class="trend"><span>${r.key}</span><meter aria-label="Recebido em ${r.key}" value="${r.amount}" max="${max}"></meter><b>${money(r.amount)}</b></div>`).join('')}</article>
 <h2>Contratos ativos por plano</h2>
 <section>${
   plans
     .map((plan) => {
       const rows = active.filter((a) => a.plan === plan);
       return `<article>${escape(plan)} · ${rows.length}<strong>${total(rows)}</strong>por mês</article>`;
     })
     .join('') || 'Sem contratos ativos.'
 }</section>
 <h2>Clientes e mensalidades</h2>
 ${
   accounts
     .map((a) => {
       const rows = invoices.filter((i) => i.account === a.id);
       const late = rows.some((i) => !i.paid && i.due < today);
       return `<details ${late ? 'open' : ''}><summary>${escape(a.id)} · ${escape(a.plan)} · ${money(a.cents)} / mês · ${a.stopped ? 'Encerrada' : a.start > today ? 'Agendada' : 'Ativa'} ${late ? '<em>Em atraso</em>' : ''}</summary>
 <p>Início em ${date(a.start)}${a.stopped ? ' · encerrada em ' + date(a.stopped) : ''}</p>
 <ul>${rows.map((i) => `<li>${date(i.due)} · ${money(i.cents)} · ${receipt(i, today)}<code>${escape(i.id)}</code></li>`).join('') || '<li>Sem mensalidades geradas.</li>'}</ul></details>`;
     })
     .join('') || '<p>Nenhuma assinatura cadastrada.</p>'
 }</html>`;
}
