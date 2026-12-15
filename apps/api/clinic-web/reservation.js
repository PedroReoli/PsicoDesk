const status = document.querySelector('[role=status]');
const confirm = document.querySelector('button');
let invitation = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
let revision = 0;
async function send(action) {
  const view = ++revision;
  confirm.disabled = true;
  try {
    if (!invitation) throw new Error();
    const response = await fetch('./api/reservation', {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Healthly-Clinic': '1' },
      body: JSON.stringify({ invitation, action }),
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (view !== revision) return;
    const format = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeStyle: 'short' });
    status.textContent =
      (data.confirmed ? 'Presença confirmada. ' : 'Confira antes de confirmar. ') +
      format.format(new Date(data.startsAt)) +
      ' até ' +
      format.format(new Date(data.endsAt)) +
      ' (' +
      format.resolvedOptions().timeZone +
      ').';
    confirm.hidden = data.confirmed;
    confirm.disabled = data.confirmed;
    if (data.confirmed) invitation = '';
  } catch {
    if (view !== revision) return;
    confirm.hidden = true;
    status.textContent =
      action === 'confirm'
        ? 'Não foi possível verificar o resultado. Consulte a clínica antes de tentar novamente.'
        : 'Convite indisponível. Verifique a conexão ou peça um novo link à clínica.';
  }
}
confirm.addEventListener('click', () => send('confirm'));
window.addEventListener('pagehide', () => {
  revision++;
  invitation = '';
  confirm.hidden = true;
  status.textContent = 'Reabra o convite para consultar o horário.';
});
void send('view');
