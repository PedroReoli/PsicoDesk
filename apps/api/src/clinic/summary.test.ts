// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';
import { careSummary, summaryChanges } from '../../clinic-web/summary.js';
const record = {
  kind: 'allergies',
  id: 'a',
  version: 1,
  createdAt: new Date().toISOString(),
  status: 'reported',
  source: 'Profissional',
  author: 'Clínica',
  review: 'Entrevista',
  items: [
    {
      substance: '<img src=x>',
      reaction: 'Teste',
      when: 'Incerto',
      severity: 'unknown',
      certainty: 'suspected',
    },
  ],
};
const ready = async () =>
  vi.waitFor(() => expect(document.querySelector('[aria-busy]')).toBeNull());
async function click(label: string) {
  const b = Array.from(document.querySelectorAll('button')).find(
    (btn) => btn.textContent === label,
  );
  expect(b, label).toBeDefined();
  b!.click();
  await ready();
}
function mount(
  canWrite: boolean,
  read: (kind: string, id?: string) => Promise<unknown>,
  save = vi.fn(async (_input: object) => {}),
) {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  careSummary(root, { patientName: 'Paciente', canWrite, read, save });
  return root;
}
it('mantém listas e revisões separadas, exige retirada explícita e preserva a origem', async () => {
  let current: object = record;
  const save = vi.fn(async (input: object) => {
    current = { ...record, ...input, id: 'b', version: 2 };
  });
  const root = mount(
    true,
    async (kind, id) => ({ entry: kind === 'medications' ? null : id ? record : current }),
    save,
  );
  await ready();
  expect(root.textContent).toContain('Ainda não revisado');
  expect(root.textContent).toContain('Suspeita');
  expect(root.querySelector('img')).toBeNull();
  await click('Revisar');
  const state = root.querySelector<HTMLSelectElement>('[name=status]')!;
  const change = () => {
    state.value = 'unknown';
    state.dispatchEvent(new Event('change'));
  };
  change();
  expect(state.value).toBe('reported');
  await click('Retirar desta revisão');
  change();
  root.querySelector<HTMLInputElement>('[name=source]')!.value = 'Entrevista atual';
  root.querySelector<HTMLTextAreaElement>('[name=review]')!.value = 'Relato divergente';
  await click('Conferir alterações');
  expect(root.textContent).toContain('Saiu da lista · <img src=x>');
  expect(root.querySelector('img')).toBeNull();
  expect(save).not.toHaveBeenCalled();
  change();
  expect(root.textContent).not.toContain('Saiu da lista');
  await click('Salvar revisão');
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      previousId: 'a',
      kind: 'allergies',
      items: [],
      status: 'unknown',
      source: 'Entrevista atual',
    }),
  );
  expect(root.textContent).toContain('Informação desconhecida');
  await click('Histórico');
  expect(root.textContent).toContain('Revisão 1 → revisão 2');
  expect(root.textContent).toContain('fora de vigência');
  expect(root.textContent).toContain('Suspeita');
  await click('Fechar histórico');
  expect(root.textContent).not.toContain('Suspeita');
});
it('não permite editar com leitura e limpa o resumo ao perder acesso', async () => {
  let denied = false;
  const root = mount(false, async (kind) => {
    if (denied) throw Object.assign(new Error(), { status: 403 });
    return {
      entry:
        kind === 'medications'
          ? {
              ...record,
              kind,
              items: [{ name: 'Exemplo', regimen: 'Informado', use: 'uncertain' }],
            }
          : null,
    };
  });
  await ready();
  expect(root.textContent).toContain('Uso a confirmar');
  expect(root.textContent).not.toContain('Revisar');
  denied = true;
  await click('Atualizar');
  expect(root.textContent).toContain('Acesso encerrado');
  expect(root.textContent).not.toContain('Exemplo');
});

it('compara ocorrências sem fundir repetições ou inferir equivalência', () => {
  const a = { name: 'A', regimen: 'Descrição', use: 'current' };
  const b = { ...a, name: 'B' };
  const before = { kind: 'medications', status: 'reported', items: [a, b, a] };
  const after = { ...before, items: [b, { ...a, name: ' A ' }, { ...a, use: 'uncertain' }] };
  expect(summaryChanges(before, after)).toEqual({
    added: [2],
    removed: [2],
    unchanged: 2,
    statusChanged: false,
  });
  expect(() => summaryChanges(before, record)).toThrow();
});

it('compara a versão exibida pelo portal e encerra a consulta ao perder o vínculo', async () => {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const entry = { ...record, version: 2, id: 'b', previousId: 'a', status: 'none', items: [] };
  const compare = vi
    .fn()
    .mockResolvedValueOnce({ entry, previous: record })
    .mockRejectedValueOnce({ status: 403 });
  careSummary(root, {
    patientName: 'Teste',
    canWrite: false,
    read: async (kind) => ({ entry: kind === 'allergies' ? entry : null }),
    compare,
    save: vi.fn(),
  });
  await ready();
  await click('Histórico');
  expect(compare).toHaveBeenCalledWith('allergies', 'b');
  expect(root.textContent).toContain('Saiu da lista');
  await click('Fechar histórico');
  await click('Histórico');
  expect(root.textContent).toContain('Acesso encerrado');
  expect(root.textContent).not.toContain('Suspeita');
});
