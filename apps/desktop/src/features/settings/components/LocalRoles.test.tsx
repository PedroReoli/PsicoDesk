import { UserForm } from './UserForm';
import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LocalRoles } from './LocalRoles';
import { canViewNavigationItem } from '../../../shared/constants/navigation';
import { invokeCommand } from '../../../shared/services/tauriClient';

vi.mock('../../../shared/services/tauriClient', () => ({ invokeCommand: vi.fn() }));
const role = {
  id: 'one',
  name: 'Consulta',
  base: 'receptionist',
  version: 3,
  members: ['a'],
  policy: {
    patients: 'none',
    schedule: 'read',
    finance: 'none',
    records: 'none',
    documents: 'none',
  } as const,
};
it('oculta módulos e impede acesso por rota direta mesmo com um perfil mais amplo', () => {
  expect(canViewNavigationItem('receptionist', '/agenda', role)).toBe(true);
  expect(canViewNavigationItem('receptionist', '/pacientes', role)).toBe(false);
  expect(
    canViewNavigationItem('psychologist', '/relatorios', {
      ...role,
      policy: { ...role.policy, schedule: 'none' },
    }),
  ).toBe(false);
  expect(
    canViewNavigationItem('receptionist', '/prontuario', {
      ...role,
      policy: { ...role.policy, records: 'write' },
    }),
  ).toBe(false);
});
it('exige confirmação ao restaurar permissões e mantém a versão ao salvar', async () => {
  vi.mocked(invokeCommand)
    .mockResolvedValueOnce([role])
    .mockResolvedValueOnce([{ ...role, members: [], version: 4 }]);
  render(
    <LocalRoles
      sessionToken="test"
      users={[
        {
          id: 'a',
          username: 'rec',
          role: 'receptionist',
          displayName: 'Pessoa',
          status: 'active',
          createdAt: '',
        },
      ]}
    />,
  );
  fireEvent.click(screen.getByText('Gerenciar cargos'));
  fireEvent.change(await screen.findByLabelText('Cargo'), { target: { value: 'one' } });
  expect(screen.getByLabelText('Agenda')).toHaveValue('read');
  expect(screen.queryByLabelText('Prontuário')).toBeNull();
  fireEvent.click(screen.getByLabelText(/@rec/));
  const save = screen.getByRole('button', { name: 'Salvar cargo' });
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Confirmo que/));
  fireEvent.click(save);
  expect(await screen.findByRole('status')).toHaveTextContent('Cargo salvo');
  expect(invokeCommand).toHaveBeenLastCalledWith('save_local_role', {
    sessionToken: 'test',
    input: { ...role, members: [] },
  });
});

it('exige decisão explícita sobre o cargo ao criar a conta e envia a versão exibida', async () => {
  vi.mocked(invokeCommand).mockResolvedValueOnce([role]);
  const submit = vi.fn().mockResolvedValue(undefined);
  render(<UserForm ownerToken="owner" onSubmit={submit} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Recepção' }));
  const select = await screen.findByLabelText('Cargo local');
  const button = screen.getByRole('button', { name: 'Criar usuário' });
  expect(button).toBeDisabled();
  fireEvent.change(select, { target: { value: 'one' } });
  fireEvent.change(screen.getByLabelText(/^Nome de exibição/), { target: { value: 'Pessoa' } });
  fireEvent.change(screen.getByLabelText(/^Usuário/), { target: { value: 'pessoa' } });
  fireEvent.change(screen.getByLabelText(/^Senha temporária/), {
    target: { value: 'senha-ficticia' },
  });
  fireEvent.click(button);
  expect(submit).toHaveBeenCalledWith(
    expect.objectContaining({ role: 'receptionist', localRole: { id: 'one', version: 3 } }),
  );
});
