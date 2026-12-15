// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { observationBoard } from '../../clinic-web/observations.js';

const base = {
  id: 'a',
  action: 'measure',
  indicator: 'Teste',
  method: 'v1',
  unit: 'kg',
  observedOn: '2020-01-01',
  value: '-0.05',
  author: 'Profissional',
  createdAt: '2020-01-05T10:00:00Z',
  own: true,
  context: '<img src=x>',
};
function mount(items: object[], canWrite = true) {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const save = vi.fn(async (data: object) => {
    items.unshift({ ...base, ...data, id: 'new' });
  });
  const list = vi.fn(async (before?: string) =>
    before
      ? { items: items.slice(1) }
      : { items: items.slice(0, 1), next: items.length > 1 ? 'next' : null },
  );
  observationBoard(root, { patientName: 'Paciente', list, save, canWrite });
  const ready = async () => vi.waitFor(() => expect(root.hasAttribute('aria-busy')).toBe(false));
  const click = async (label: string) => {
    const btn = [...root.querySelectorAll('button')].find((node) => node.textContent === label);
    expect(btn).toBeDefined();
    btn?.click();
    await ready();
  };
  const input = (name: string) => root.querySelector<HTMLInputElement>('[name="' + name + '"]')!;
  return { root, save, list, ready, click, input };
}
it('separa unidades e métodos, ignora medidas invalidadas e preserva as casas decimais', async () => {
  const { root, ready, list } = mount(
    [
      {
        action: 'void',
        voids: 'bad',
        reason: 'Erro de digitação',
        author: 'Equipe',
        createdAt: base.createdAt,
      },
      { ...base, id: 'bad', observedOn: '2021-03-01', value: '99' },
      { ...base, id: 'v2', method: 'v2', value: '35' },
      { ...base, id: 'g', unit: 'g', value: '350' },
      base,
      { ...base, id: 'b', observedOn: '2020-02-01', value: '0.100001' },
    ],
    false,
  );
  await ready();
  expect(list).toHaveBeenCalledWith('next');
  expect(root.querySelectorAll('article')).toHaveLength(3);
  expect(root.textContent).toContain('+0,150001 kg');
  expect(root.textContent).toContain('Erro de digitação');
  expect(root.querySelector('img')).toBeNull();
  expect(root.textContent).not.toMatch(/Nova medida|Repetir medida|Invalidar/);
});
it('repete só a definição, aceita vírgula e preserva invalidações', async () => {
  const { root, save, ready, click, input } = mount([base]);
  await ready();
  await click('Repetir medida');
  expect(input('method').value).toBe('v1');
  expect(input('context').value).toBe('');
  expect(input('value').value).toBe('');
  input('value').value = '0,04';
  input('observedOn').value = '2020-01-01';
  await click('Registrar medida');
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ value: '0.04', action: 'measure' }));
  expect(root.textContent).toContain('mais de uma medida');
  expect(root.textContent).not.toContain('Variação');
  await click('Invalidar');
  input('reason').value = 'Lançamento duplicado';
  await click('Confirmar invalidação');
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ action: 'void', voids: 'new' }));
  expect(root.querySelector('s')?.textContent).toContain('0,04');
});

it('preserva a variação máxima permitida sem arredondar as casas decimais', async () => {
  const { root, ready } = mount(
    [
      { ...base, value: '-999999999.999999' },
      { ...base, id: 'b', observedOn: '2020-02-01', value: '999999999.999999' },
    ],
    false,
  );
  await ready();
  expect(root.textContent).toContain('+1999999999,999998');
});
