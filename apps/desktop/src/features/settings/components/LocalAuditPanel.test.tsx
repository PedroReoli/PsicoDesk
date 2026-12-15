import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { settingsService } from '../services/settings.service';
import { LocalAuditPanel } from './LocalAuditPanel';

vi.mock('../services/settings.service', () => ({ settingsService: { listAudit: vi.fn() } }));

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <LocalAuditPanel sessionToken="fixture-session" userId="fixture-owner" />
    </QueryClientProvider>,
  );
}

describe('Auditoria local', () => {
  beforeEach(() => {
    vi.mocked(settingsService.listAudit).mockReset();
  });

  it('consulta somente ao abrir e conserva a paginação do filtro escolhido', async () => {
    vi.mocked(settingsService.listAudit)
      .mockResolvedValueOnce({ items: [], nextCursor: null })
      .mockResolvedValueOnce({
        items: [
          {
            id: 'audit-1',
            action: 'auth.login',
            actorName: 'Responsável',
            result: 'denied',
            createdAt: '2026-12-12T14:00:00Z',
          },
        ],
        nextCursor: '25',
      })
      .mockResolvedValueOnce({
        items: [
          {
            id: 'audit-2',
            action: 'auth.login',
            actorName: null,
            result: 'denied',
            createdAt: '2026-12-12T13:00:00Z',
          },
        ],
        nextCursor: null,
      });

    renderPanel();
    expect(settingsService.listAudit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ver auditoria' }));
    await screen.findByText('Nenhum evento neste filtro.');
    fireEvent.click(screen.getByRole('button', { name: 'Negado' }));
    await screen.findByText(/Responsável/);
    fireEvent.click(screen.getByRole('button', { name: 'Ver mais eventos' }));
    await screen.findByText(/Sistema/);
    expect(settingsService.listAudit).toHaveBeenCalledWith('fixture-session', '25', 'denied', null);
    expect(screen.getAllByText('Tentativa de entrada')).toHaveLength(2);
  });

  it('mostra a falha do comando e permite tentar novamente', async () => {
    vi.mocked(settingsService.listAudit)
      .mockRejectedValueOnce(new Error('Auditoria indisponível.'))
      .mockResolvedValueOnce({ items: [], nextCursor: null });
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Ver auditoria' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Auditoria indisponível.');
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    await screen.findByText('Nenhum evento neste filtro.');
  });
  it('valida o identificador localmente e combina paciente com resultado', async () => {
    vi.mocked(settingsService.listAudit).mockResolvedValue({ items: [], nextCursor: null });
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Ver auditoria' }));
    await screen.findByText('Nenhum evento neste filtro.');
    const input = screen.getByLabelText('Identificador do paciente');
    const submit = screen.getByRole('button', { name: 'Filtrar por paciente' });
    fireEvent.change(input, { target: { value: 'Texto privado' } });
    fireEvent.click(submit);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(settingsService.listAudit).toHaveBeenCalledTimes(1);
    const id = '12345678-1111-4444-aaaa-123456789abc';
    fireEvent.change(input, { target: { value: id.toUpperCase() } });
    fireEvent.click(submit);
    await waitFor(() => {
      expect(settingsService.listAudit).toHaveBeenLastCalledWith('fixture-session', null, null, id);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Negado' }));
    await waitFor(() => {
      expect(settingsService.listAudit).toHaveBeenLastCalledWith(
        'fixture-session',
        null,
        'denied',
        id,
      );
    });
    fireEvent.click(screen.getByRole('button', { name: 'Limpar paciente' }));
    await waitFor(() => {
      expect(settingsService.listAudit).toHaveBeenLastCalledWith(
        'fixture-session',
        null,
        'denied',
        null,
      );
    });
  });
});
