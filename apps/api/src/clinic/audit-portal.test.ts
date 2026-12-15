// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

it('mantém a referência de auditoria ao paginar e permite voltar a todos os recursos', async () => {
  document.body.innerHTML = '<main id="app"></main>';
  const ref = 'import-' + 'b'.repeat(32);
  const urls: string[] = [];
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === './api/me')
      return Response.json({
        id: crypto.randomUUID(),
        name: 'Titular',
        clinicName: 'Clínica',
        owner: true,
        permissions: { patients: 'read' },
      });
    if (!url.startsWith('./api/audit?')) return Response.json({ items: [] });
    urls.push(url);
    const older = url.includes('before=');
    return Response.json({
      items: [
        {
          id: older ? '1' : '2',
          action: older ? 'clinic.import.authorized' : 'clinic.import.completed',
          resource: 'clinic',
          resourceId: ref,
          staffName: 'Titular de teste',
          staffId: 'usuário',
          result: 'success',
          createdAt: '2025-01-02T10:00:00Z',
        },
      ],
      next: older ? null : '2',
    });
  });
  const click = async (label: string) => {
    const element = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === label,
    );
    expect(element, label).toBeDefined();
    element!.click();
    await tick();
  };
  try {
    await import('../../clinic-web/app.js');
    await tick();
    await click('Auditoria');
    await click('Ver eventos desta referência');
    expect(urls.at(-1)).toBe('./api/audit?resourceId=' + ref);
    await click('Carregar mais');
    expect(urls.at(-1)).toBe('./api/audit?before=2&resourceId=' + ref);
    expect(document.body.textContent).toContain('clinic.import.authorized');
    await click('Mostrar todos os recursos');
    expect(urls.at(-1)).toBe('./api/audit?');
    expect(document.body.textContent).not.toContain('clinic.import.authorized');
    const search = document.querySelector<HTMLInputElement>('input[name=resourceId]')!;
    search.value = 'Texto clínico que deve ficar no navegador';
    const count = urls.length;
    await click('Buscar referência');
    expect(urls).toHaveLength(count);
    search.value = ref.toUpperCase();
    await click('Buscar referência');
    expect(urls.at(-1)).toBe('./api/audit?resourceId=' + ref);
    await click('Limpar filtros');
    const a = crypto.randomUUID(),
      b = crypto.randomUUID();
    const patient = document.querySelector<HTMLInputElement>('input[name=patientId]')!;
    const staff = document.querySelector<HTMLInputElement>('input[name=staffId]')!;
    patient.value = 'Nome confidencial';
    await click('Buscar referência');
    expect(urls.join(' ')).not.toContain('Nome');
    patient.value = a.toUpperCase();
    staff.value = b;
    await click('Buscar referência');
    expect(urls.at(-1)).toBe('./api/audit?patientId=' + a + '&staffId=' + b);
    expect(document.body.textContent).toContain('Titular de teste');
    await click('Carregar mais');
    expect(urls.at(-1)).toBe('./api/audit?before=2&patientId=' + a + '&staffId=' + b);
    await click('Limpar filtros');
    expect(urls.at(-1)).toBe('./api/audit?');
  } finally {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  }
});
