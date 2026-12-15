import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { dentalHistory } from '../../../../../api/clinic-web/odontogram.js';
import { DentalHistory } from './DentalHistory';
const row = {
  id: 'a',
  patientId: 'A',
  createdAt: '2025-02-10T12:00:00Z',
  authorName: 'Profissional',
  contentHash: 'teste',
  body: 'Exame odontológico\n\nEvento · 10/02/2025 · Presencial\n\nOdontologia · CRO fictício\n\nLocal do registro\nDentes\n\nOdontograma\n16 | Oclusal | Texto <img src=x>\n81 | Incisal | Teste de outro dente\n\nNotas finais',
};
it('separa dentes, pacientes e adendos do texto local sem interpretar HTML', async () => {
  const records = [
    { ...row, id: 'c', amendmentOf: 'b', body: 'Segundo adendo' },
    { ...row, id: 'b', amendmentOf: 'a', body: 'Primeiro adendo' },
    { ...row, id: 'privado', amendmentOf: 'a', patientId: 'B', body: 'Outro paciente' },
    row,
  ];
  const { container, rerender } = render(<DentalHistory records={records} patientId="A" />);
  fireEvent.click(screen.getByText('Histórico por dente'));
  expect(await screen.findByText('Texto <img src=x>')).toBeVisible();
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByText('Primeiro adendo')).toBeVisible();
  expect(screen.getByText('Segundo adendo')).toBeVisible();
  expect(screen.queryByText('Outro paciente')).toBeNull();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '81' } });
  expect(screen.getByText('Teste de outro dente')).toBeVisible();
  expect(screen.queryByText('Texto <img src=x>')).toBeNull();
  fireEvent.click(screen.getByText('Ver registro de origem'));
  expect(screen.getByText(/Notas finais/)).toBeVisible();
  rerender(<DentalHistory records={records} patientId="B" />);
  expect(container.textContent).not.toContain('Notas finais');
  expect(screen.queryByRole('combobox')).toBeNull();
});
it('preserva seleção durante paginação e ignora linhas ambíguas ou repetidas', async () => {
  const host = document.createElement('div');
  const add = dentalHistory(host, 'A');
  add(
    [
      { ...row, id: 'invalid', body: row.body + '\n\nOdontograma\n22 | Mesial | Duplicado' },
      { ...row, id: 'generic', body: 'Evolução livre\n\n' + row.body },
    ],
    true,
  );
  const panel = host.querySelector('details');
  if (!panel) throw new Error('Painel ausente');
  expect(panel.hidden).toBe(true);
  add([row], true);
  panel.open = true;
  await waitFor(() => {
    expect(host.textContent).toContain('Identificado no texto');
  });
  expect(host.textContent).toContain('Histórico parcial');
  const picker = host.querySelector('select');
  if (!picker) throw new Error('Seletor ausente');
  picker.value = '81';
  add([
    row,
    {
      ...row,
      id: 'other',
      encounter: {
        template: 'Exame odontológico',
        fields: { Odontograma: '81 | Lingual | Fonte estruturada' },
        occurredAt: row.createdAt,
      },
    },
  ]);
  expect(picker.value).toBe('81');
  expect(picker.selectedOptions[0]?.textContent).toBe('81 · 2');
  expect(host.textContent).toContain('Fonte estruturada');
  expect(host.textContent).not.toContain('Histórico parcial');
  expect(picker.options).toHaveLength(2);
});
