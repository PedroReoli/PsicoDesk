import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { AppHeader } from './AppHeader';
it('abre busca pelo teclado, respeita o cargo e restaura o foco ao fechar', () => {
  render(
    <MemoryRouter>
      <AppHeader userDisplayName="Teste" userRole="receptionist" onLogout={vi.fn()} />
    </MemoryRouter>,
  );
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  const search = screen.getByRole('searchbox');
  expect(search).toHaveFocus();
  expect(screen.queryByRole('link', { name: 'Prontuário' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Financeiro' })).toBeNull();
  fireEvent.change(search, { target: { value: 'sessoes' } });
  expect(screen.getByRole('link', { name: 'Agenda' })).toBeInTheDocument();
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(screen.getByRole('button', { name: 'Buscar módulo' })).toHaveFocus();
});

it('permite conferir o primeiro resultado e abrir pelo Enter', () => {
  render(
    <MemoryRouter>
      <AppHeader userDisplayName="Teste" userRole="receptionist" onLogout={vi.fn()} />
      <Routes>
        <Route path="/" element={null} />
        <Route path="/agenda" element={<h1>Agenda aberta</h1>} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Buscar módulo' }));
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'agenda' } });
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  expect(screen.getByRole('link', { name: 'Agenda' })).toHaveFocus();
  search.focus();
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(screen.getByRole('heading', { name: 'Agenda aberta' })).toBeInTheDocument();
  expect(screen.queryByRole('searchbox')).toBeNull();
});
