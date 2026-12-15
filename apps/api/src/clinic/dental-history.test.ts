// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';

it('descarta o histórico quando o vínculo deixa de permitir a próxima página', async () => {
  document.body.innerHTML = '<main id="app"></main>';
  const patientId = crypto.randomUUID();
  const user = {
    id: crypto.randomUUID(),
    name: 'Usuário fictício',
    clinicName: 'Teste',
    discipline: 'Odontologia',
    permissions: { patients: 'read', records: 'read' },
  };
  const path = './api/patients/' + patientId;
  const id = crypto.randomUUID();
  let linked = true;
  const fetch = vi.fn(async (url: string) => {
    if (url === './api/me') return Response.json(user);
    if (url === './api/care/patients')
      return Response.json({ items: linked ? [{ id: patientId, name: 'Paciente fictício' }] : [] });
    if (url.startsWith(path + '/care-summary?')) return Response.json({ entry: null });
    if (url === path + '/encounters')
      return Response.json({
        items: [
          {
            id,
            createdAt: '2026-01-01T12:00:00Z',
            data: {
              author: 'Equipe fictícia',
              patientId,
              body: 'Registro sigiloso',
              encounter: {
                template: 'Exame odontológico',
                occurredAt: '2025-11-10T11:00:00Z',
                fields: { Odontograma: '16 | Oclusal | Dado sigiloso' },
              },
            },
          },
        ],
        next: id,
      });
    return Response.json({ items: [] });
  });
  vi.stubGlobal('fetch', fetch);
  const click = (label: string) => {
    const target = [...document.querySelectorAll('button,summary')].find(
      (item) => item.textContent === label,
    );
    if (!(target instanceof HTMLElement)) throw new Error(label);
    target.click();
  };
  try {
    await import('../../clinic-web/app.js');
    await vi.waitFor(() =>
      expect(document.querySelector('nav')?.textContent).toContain('Prontuários'),
    );
    click('Prontuários');
    await vi.waitFor(() => expect(document.querySelector('select[name=patient]')).toBeTruthy());
    const picker = document.querySelector<HTMLSelectElement>('select[name=patient]')!;
    picker.value = patientId;
    picker.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('Histórico parcial'));
    click('Histórico por dente');
    await vi.waitFor(() => expect(document.body.textContent).toContain('Dado sigiloso'));
    linked = false;
    click('Carregar todo o prontuário para consultar dentes');
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Não há pacientes vinculados'),
    );
    expect(document.body.textContent).not.toContain('sigiloso');
    expect(fetch.mock.calls.some(([url]) => url === path + '/encounters?before=' + id)).toBe(true);
  } finally {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  }
});
