import { render, screen, fireEvent } from '@testing-library/react';
import { it, expect } from 'vitest';
import { AmendmentContext } from './AmendmentContext';
import type { ClinicalRecord } from '../types/clinical-record.types';

const row = (id: string, amendmentOf: string | null, patientId = 'one'): ClinicalRecord => ({
  id,
  amendmentOf,
  patientId,
  body: 'Texto ' + id,
  authorName: 'Pessoa',
  createdAt: '2026-01-01T10:00:00Z',
  contentHash: 'test',
});
function show(...ancestors: ClinicalRecord[]) {
  render(
    <AmendmentContext
      record={row('current', 'previous')}
      records={new Map(ancestors.map((entry) => [entry.id, entry]))}
    />,
  );
  fireEvent.click(screen.getByText('Ver registro anterior'));
}

it('abre a sequência em ordem e recolhe os textos', async () => {
  show(row('original', null), row('previous', 'original'));
  expect(await screen.findByText('Registro original')).toBeVisible();
  expect(screen.getAllByText(/^Texto/).map((item) => item.textContent)).toEqual([
    'Texto previous',
    'Texto original',
  ]);
  fireEvent.click(screen.getByText('Fechar contexto'));
  await screen.findByText('Ver registro anterior');
  expect(screen.queryByText('Texto original')).toBeNull();
});

it('não exibe referência de outro paciente', async () => {
  show(row('previous', null, 'two'));
  expect(await screen.findByRole('status')).toHaveTextContent('indisponível');
  expect(screen.queryByText('Texto previous')).toBeNull();
});

it('interrompe referências circulares sem repetir o registro atual', async () => {
  show(row('previous', 'current'), row('current', 'previous'));
  expect(await screen.findByRole('status')).toHaveTextContent('indisponível');
  expect(screen.queryByText('Texto current')).toBeNull();
  expect(screen.getAllByText('Texto previous')).toHaveLength(1);
});
