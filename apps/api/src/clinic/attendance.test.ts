// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';
import { attendanceReport } from '../../clinic-web/attendance.js';

it('distingue faltas, cancelamentos e agenda aberta e recalcula o denominador após filtrar', async () => {
  const root = document.createElement('section');
  document.body.replaceChildren(root);
  const row = (status: string, count: number, professionalId = 'one', kind = 'individual') => ({
    professionalId,
    professional: professionalId === 'one' ? 'Ana' : '<img src=x>',
    status,
    count,
    kind,
  });
  const load = vi.fn(async (_range: { from: string; to: string }) => ({
    items: [
      row('completed', 3),
      row('no_show', 1),
      row('cancelled', 2),
      row('confirmed', 2, 'two', 'group'),
      row('scheduled', 2, 'two'),
    ],
  }));
  attendanceReport(root, load);
  const ready = async () =>
    vi.waitFor(() => expect(root.querySelector('button')?.disabled).toBe(false));
  await ready();
  const metrics = () => Array.from(root.querySelectorAll('strong')).map((el) => el.textContent);
  expect(metrics()).toEqual(['10', '3', '25%', '20%']);
  expect(root.querySelector('img')).toBeNull();
  const choose = (name: string, value: string) => {
    const input = root.querySelector<HTMLSelectElement>('[name=' + name + ']')!;
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  choose('professional', 'two');
  expect(metrics()).toEqual(['4', '0', '—', '0%']);
  choose('kind', 'group');
  expect(metrics()).toEqual(['2', '0', '—', '0%']);
  choose('professional', 'one');
  expect(root.textContent).toContain('Nenhum agendamento');
  const start = root.querySelector<HTMLInputElement>('[name=from]')!;
  const end = root.querySelector<HTMLInputElement>('[name=to]')!;
  start.value = '2024-02-29';
  end.value = '2024-02-29';
  start.dispatchEvent(new Event('input', { bubbles: true }));
  expect(root.querySelector('table')).toBeNull();
  root.querySelector('button')!.click();
  await ready();
  expect(load).toHaveBeenLastCalledWith({
    from: new Date(2024, 1, 29).toISOString(),
    to: new Date(2024, 2, 1).toISOString(),
  });
  start.value = '2020-01-01';
  root.querySelector('button')!.click();
  await ready();
  expect(load).toHaveBeenCalledTimes(2);
  expect(root.textContent).toContain('até 366 dias');
  expect(root.querySelector('table')).toBeNull();
});
