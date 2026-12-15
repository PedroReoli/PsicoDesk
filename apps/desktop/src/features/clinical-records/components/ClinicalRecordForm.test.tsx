import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ClinicalRecordForm } from './ClinicalRecordForm';

vi.mock('../../auth/hooks/useAuthSession', () => ({
  useAuthSession: () => ({
    session: { user: { professionalRegistration: 'Psicoterapia · Registro fictício' } },
  }),
}));

it('mostra exatamente a síntese compartilhada e limpa a prévia quando a decisão muda', async () => {
  const save = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  const { container } = render(<ClinicalRecordForm onSubmit={save} />);
  function change(label: RegExp, value: string) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  change(/^Modelo clínico/, 'Encerramento de psicoterapia');
  change(/^Desfecho/, 'Transferência');
  change(/^Destino, comunicação/, 'Detalhe de outro desfecho');
  change(/^Período, evolução/, 'Evolução fictícia');
  change(/^Orientações, apoio/, 'Síntese a conferir');
  change(/^Texto livre/, '<img src=x>');
  const open = screen.getByText('Conferir texto compartilhado');
  fireEvent.click(open);
  const text = () => container.querySelector('details p')?.textContent;
  await waitFor(() => {
    expect(text()).toContain('Detalhe de outro desfecho');
  });
  expect(save).not.toHaveBeenCalled();
  change(/^Desfecho/, 'Conclusão acordada');
  expect(text()).toBe('');
  fireEvent.click(open);
  await waitFor(() => {
    expect(text()).toContain('Conclusão acordada');
  });
  expect(text()).not.toContain('Detalhe de outro desfecho');
  expect(text()).toContain('<img src=x>');
  expect(container.querySelector('img')).toBeNull();
  const expected = text();
  fireEvent.click(screen.getByText('Salvar registro'));
  await waitFor(() => {
    expect(save).toHaveBeenCalledWith(expected);
  });
});
it('mantém as anotações restritas fora dos modelos e da prévia compartilhada', () => {
  render(<ClinicalRecordForm restricted onSubmit={vi.fn()} />);
  expect(screen.getByLabelText('Conteúdo restrito ao autor')).toBeVisible();
  expect(screen.queryByText('Conferir texto compartilhado')).toBeNull();
  expect(screen.queryByLabelText(/^Modelo clínico/)).toBeNull();
});
