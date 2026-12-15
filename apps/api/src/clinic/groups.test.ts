// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { groupBoard } from '../../clinic-web/groups.js';
import { groupSessionInput } from './schema.js';
it('exige participantes distintos e evita reaproveitamento de evoluções em outra sessão', async () => {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  const sessions: object[] = [];
  const list = vi.fn(async () => ({ items: sessions }));
  const save = vi.fn(async (raw: object) => {
    const { participants, ...input } = groupSessionInput.parse(raw);
    sessions.push({
      ...input,
      id: input.requestId,
      revision: 0,
      author: 'Equipe',
      createdAt: new Date().toISOString(),
      members: participants.map((m) => ({ patientId: m.patientId })),
    });
  });
  const amendments = vi.fn(async () => ({ items: [] as object[] }));
  const amend = vi
    .fn()
    .mockRejectedValueOnce({ status: 409, message: 'Atualize' })
    .mockResolvedValue({});
  groupBoard(root, {
    amendments,
    amend,
    patients: [
      [a, 'Pessoa A'],
      [b, 'Pessoa B'],
    ],
    list,
    save,
    canWrite: true,
  });
  const ready = () => vi.waitFor(() => expect(root.hasAttribute('aria-busy')).toBe(false));
  const click = async (label: string) => {
    const b = [...root.querySelectorAll('button')].find((item) => item.textContent === label);
    expect(b, label).toBeDefined();
    b!.click();
    await ready();
  };
  const field = (key: string) => root.querySelector<HTMLInputElement>('[name="' + key + '"]')!;
  await ready();
  await click('Nova sessão');
  for (const [key, value] of Object.entries({
    series: 'Grupo teste',
    duration: '45',
    objective: 'Objetivo comum',
    intervention: '<img src=x>',
    plan: 'Continuidade combinada',
  }))
    field(key).value = value;
  field('picker').value = a;
  await click('Adicionar participante');
  expect(root.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
  expect(root.querySelector<HTMLOptionElement>('option[value="' + a + '"]')!.disabled).toBe(true);
  field('picker').value = b;
  await click('Adicionar participante');
  const notes = root.querySelectorAll<HTMLTextAreaElement>('[name=note]');
  notes[0]!.value = 'Evolução individual alfa';
  notes[1]!.value = 'Evolução individual beta';
  await click('Salvar sessão e evoluções');
  expect(save).toHaveBeenCalledTimes(1);
  expect(root.textContent).not.toContain('individual alfa');
  expect(root.querySelector('img')).toBeNull();
  expect(root.textContent).toContain('Participantes · 2');
  await click('Adendos · 0');
  field('reason').value = 'Complemento';
  field('body').value = 'Informação da sessão';
  await click('Salvar adendo');
  expect(root.textContent).toContain('Atualize');
  expect(root.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
  amendments.mockResolvedValueOnce({
    items: [
      { version: 1, author: 'Equipe', body: '<img src=x>', createdAt: new Date().toISOString() },
    ],
  });
  await click('Revisar histórico e manter rascunho');
  expect(root.textContent).toContain('Adendo 1');
  expect(root.querySelector('img')).toBeNull();
  expect(field('body').value).toBe('Informação da sessão');
  await click('Salvar adendo');
  expect(amend).toHaveBeenLastCalledWith(
    expect.any(String),
    expect.objectContaining({ expectedVersion: 1, body: 'Informação da sessão' }),
  );
  await click('Voltar às sessões');
  await click('Nova sessão deste grupo');
  expect(field('series').value).toBe('Grupo teste');
  expect(field('intervention').value).toBe('');
  expect(root.querySelectorAll('[name=note]')).toHaveLength(0);
  list.mockRejectedValueOnce({ status: 403, message: 'Sem acesso' });
  await click('Voltar sem salvar');
  expect(root.textContent).toBe('Sem acesso');
  root.remove();
});
