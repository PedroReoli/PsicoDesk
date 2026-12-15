import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { NursingCategory } from './NursingCategory';

it('não escolhe uma categoria por padrão e envia a identificação original para evitar sobrescrita', async () => {
  const user = {
    id: '1',
    displayName: 'Pessoa fictícia',
    username: 'teste',
    role: 'psychologist' as const,
    professionalRegistration: 'Enfermagem · Coren fictício',
    status: 'active',
    createdAt: '',
  };
  const save = vi.fn().mockRejectedValue(new Error('Perfil alterado'));
  const { rerender } = render(<NursingCategory user={user} save={save} />);
  fireEvent.click(screen.getByText('Definir categoria de enfermagem'));
  const confirm = screen.getByRole('button', { name: 'Confirmar categoria' });
  expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Enfermagem (auxiliar)' } });
  fireEvent.click(confirm);
  expect(save).toHaveBeenCalledWith('1', user.professionalRegistration, 'Enfermagem (auxiliar)');
  expect(await screen.findByRole('alert')).toHaveTextContent('Perfil alterado');
  rerender(
    <NursingCategory
      user={{ ...user, professionalRegistration: 'Medicina · CRM fictício' }}
      save={save}
    />,
  );
  expect(screen.queryByRole('combobox')).toBeNull();
});
