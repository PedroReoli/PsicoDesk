import { render, screen, fireEvent } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { invokeCommand } from '../../../shared/services/tauriClient';
import { ClinicImportSettings } from './ClinicImportSettings';

vi.mock('../../../shared/services/tauriClient', () => ({ invokeCommand: vi.fn() }));
it('exige nova confirmação ao mudar o destino e mostra os totais conferidos', async () => {
  vi.mocked(invokeCommand).mockResolvedValueOnce({
    patients: 2,
    records: 4,
    documents: 5,
    summaries: 3,
    observations: 6,
    consents: { grant: 4, decline: 2, revoke: 3 },
    followUps: 7,
    openTasks: 1,
  });
  render(<ClinicImportSettings sessionToken="session" />);
  fireEvent.click(screen.getByText('Migrar cópia local'));
  const server = screen.getByLabelText(/Endereço HTTPS da clínica/);
  const code = screen.getByLabelText(/Código de migração/);
  const confirmation = screen.getByRole('checkbox');
  const submit = screen.getByRole('button', { name: 'Enviar cópia' });
  fireEvent.change(server, { target: { value: 'https://first.example' } });
  fireEvent.change(code, { target: { value: 'a'.repeat(48) } });
  fireEvent.click(confirmation);
  fireEvent.change(server, { target: { value: 'https://second.example' } });
  expect(submit).toBeDisabled();
  fireEvent.click(confirmation);
  fireEvent.click(submit);
  expect(await screen.findByRole('status')).toHaveTextContent('3 revisões do resumo');
  expect(screen.getByRole('status')).toHaveTextContent('7 eventos de acompanhamento');
  expect(screen.getByRole('status')).toHaveTextContent('4 concessões, 2 recusas e 3 revogações');
  expect(code).toHaveValue('');
  expect(invokeCommand).toHaveBeenCalledWith('send_clinic_import', {
    sessionToken: 'session',
    input: { server: 'https://second.example', code: 'a'.repeat(48) },
  });
});
