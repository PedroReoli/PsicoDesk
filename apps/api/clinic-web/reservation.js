const status = document.querySelector('[role=status]');
const confirm = document.querySelector('button');
let invitation = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
let revision = 0;
const options = document.getElementById('options');
const originalLabel = 'Manter o horário reservado';
async function send(action) {
  const view = ++revision;
  confirm.disabled = true;
  try {
    if (!invitation) throw new Error();
    const choice = options.querySelector('input:checked')?.value;
    for (const field of options.querySelectorAll('input')) field.disabled = true;
    const response = await fetch('./api/reservation', {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Healthly-Clinic': '1' },
      body: JSON.stringify({
        invitation,
        action,
        ...(action === 'confirm' && choice ? { choice } : {}),
      }),
    });
    if (view !== revision) return;
    if (response.status === 409 && action === 'confirm') {
      options.replaceChildren();
      await send('view');
      if (invitation && !confirm.hidden)
        status.prepend('A opção ficou indisponível. Escolha novamente. ');
      return;
    }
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
    options.replaceChildren();
    if (data.video) {
      confirm.hidden = true;
      if (data.video.room) {
        const url = new URL(data.video.room);
        if (url.protocol !== 'https:') throw new Error();
        const enter = document.createElement('a');
        enter.href = url.href;
        enter.target = '_blank';
        enter.rel = 'noopener noreferrer';
        enter.textContent = 'Entrar na teleconsulta em ' + url.host;
        options.append(enter);
      } else {
        const note = document.createElement('p');
        note.textContent =
          'A sala será liberada em ' + format.format(new Date(data.video.availableAt)) + '.';
        const refresh = document.createElement('button');
        refresh.textContent = 'Verificar disponibilidade';
        refresh.onclick = () => {
          refresh.disabled = true;
          void send('view');
        };
        options.append(note, refresh);
      }
      return;
    }
    if (!data.confirmed && data.alternatives?.length) {
      const group = document.createElement('fieldset');
      group.className = 'slot-choices';
      const legend = document.createElement('legend');
      legend.textContent = 'Escolha um horário';
      group.append(legend);
      for (const slot of [null, ...data.alternatives]) {
        const label = document.createElement('label');
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'slot';
        radio.value = slot?.startsAt ?? '';
        radio.checked = slot === null;
        label.append(
          radio,
          slot
            ? format.format(new Date(slot.startsAt)) +
                ' até ' +
                format.format(new Date(slot.endsAt))
            : originalLabel,
        );
        group.append(label);
      }
      options.append(group);
    }
    confirm.hidden = data.confirmed;
    confirm.disabled = data.confirmed;
    if (data.confirmed) invitation = '';
  } catch {
    if (view !== revision) return;
    options.replaceChildren();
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
  options.replaceChildren();
  invitation = '';
  confirm.hidden = true;
  status.textContent = 'Reabra o convite para consultar o horário.';
});
void send('view');
