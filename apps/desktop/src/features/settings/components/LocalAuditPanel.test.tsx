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
    expect(settingsService.listAudit).toHaveBeenCalledWith('fixture-session', '25', 'denied');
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
});
