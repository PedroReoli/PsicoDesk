// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { consentBoard } from '../../clinic-web/consents.js';

const base = {
  id: 'a',

  action: 'grant',
  purpose: 'telehealth',
  scope: '<img src=x>',
  evidence: 'Termo 01',
  author: 'Equipe',
  decidedOn: '2023-01-02',
  createdAt: '2023-01-02T14:00:00Z',
  expiresOn: '2024-01-02',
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
  consentBoard(root, { patientName: 'Paciente', list, save, canWrite });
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

it('reúne as páginas e mostra o estado sem oferecer ações em leitura', async () => {
  const { root, ready, list } = mount(
    [
      {
        action: 'revoke',
        revokes: 'a',
        decidedOn: '2023-01-03',
        author: 'Outro',
        createdAt: base.createdAt,
        evidence: 'Pedido de retirada',
      },
      base,
      { ...base, id: 'b', importReference: 'import-teste' },
    ],
    false,
  );
  await ready();
  expect(list).toHaveBeenCalledTimes(2);
  expect(root.textContent).toContain('Revogada');
  expect(root.textContent).toContain('Pedido de retirada');
  expect(root.textContent).toContain('Expirada');
  expect(root.textContent).toContain('Importado do desktop');
  expect(root.textContent).toContain('import-teste');
  expect(root.querySelector('img')).toBeNull();
  expect(root.querySelectorAll('button')).toHaveLength(1);
});
it('registra a revogação sem alterar o escopo e apaga a tela ao perder acesso', async () => {
  const { root, ready, list, save, click, input } = mount([base]);
  await ready();
  await click('Registrar revogação');
  input('party').value = 'guardian';
  input('party').dispatchEvent(new Event('change', { bubbles: true }));
  input('name').value = 'Pessoa responsável';
  input('authority').value = 'Tutela';
  input('evidence').value = 'Pedido ABC';
  await click('Confirmar revogação');
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      revokes: 'a',
      action: 'revoke',
      representative: { name: 'Pessoa responsável', authority: 'Tutela' },
    }),
  );
  expect(root.textContent).toContain('Revogada');
  list.mockRejectedValueOnce({ status: 403, message: 'Sem acesso' });
  await click('Atualizar');
  expect(root.textContent).not.toContain('Pedido ABC');
  expect(root.textContent).not.toContain('Termo 01');
});

it('exige destinatário para compartilhar e omite validade na recusa', async () => {
  const { ready, click, input, save, root } = mount([]);
  await ready();
  await click('Registrar decisão');
  for (const [key, value] of Object.entries({
    action: 'decline',
    purpose: 'sharing',
    scope: 'Descrição teste',
    party: 'patient',
    evidence: 'Pedido AB',
  })) {
    input(key).value = value;
    input(key).dispatchEvent(new Event('change', { bubbles: true }));
  }
  expect(input('expiresOn').disabled).toBe(true);
  expect(input('recipient').required).toBe(true);
  expect(root.querySelector('form')?.checkValidity()).toBe(false);
  input('recipient').value = 'Serviço de teste';
  await click('Salvar decisão');
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'decline', expiresOn: null, representative: null }),
  );
  expect(root.textContent).toContain('Recusada');
});
