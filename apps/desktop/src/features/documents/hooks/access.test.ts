import { renderHook, act, waitFor } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { useDocuments } from './useDocuments';
import { useAppointments } from '../../scheduling/hooks/useAppointments';
import { documentsService } from '../services/documents.service';
import { schedulingService } from '../../scheduling/services/scheduling.service';
import type { ClinicDocument } from '../types/document.types';
import type { Appointment } from '../../scheduling/types/appointment.types';

vi.mock('../../auth/hooks/useAuthSession', () => {
  const session = { token: 'test' };
  return { useAuthSession: () => ({ session }) };
});
it('descarta a consulta atrasada do paciente anterior', async () => {
  let finish!: (items: ClinicDocument[]) => void;
  const pending = new Promise<ClinicDocument[]>((resolve) => {
    finish = resolve;
  });
  const spy = vi
    .spyOn(documentsService, 'list')
    .mockReturnValueOnce(pending)
    .mockResolvedValueOnce([]);
  const { result, rerender } = renderHook((patient: string) => useDocuments(patient), {
    initialProps: 'a',
  });
  rerender('b');
  await waitFor(() => {
    expect(result.current.loading).toBe(false);
  });
  await act(async () => {
    finish([
      {
        id: 'a',
        patientId: 'a',
        title: 'Privado',
        documentType: 'report',
        templateVersion: 1,
        createdAt: '2026-01-01',
        checksum: 'test',
      },
    ]);
    await pending;
  });
  expect(result.current.documents).toEqual([]);
  spy.mockRestore();
});
it('não restaura a agenda anterior após recusa da nova consulta', async () => {
  let finish!: (items: Appointment[]) => void;
  const pending = new Promise<Appointment[]>((resolve) => {
    finish = resolve;
  });
  const spy = vi
    .spyOn(schedulingService, 'list')
    .mockReturnValueOnce(pending)
    .mockRejectedValueOnce(new Error('Acesso negado'));
  const { result, rerender } = renderHook((week: Date) => useAppointments(week), {
    initialProps: new Date(2026, 1, 1),
  });
  rerender(new Date(2026, 1, 9));
  await waitFor(() => {
    expect(result.current.error).toBe('Acesso negado');
  });
  await act(async () => {
    finish([
      {
        id: 'id',
        patientId: 'p',
        patientName: 'Privado',
        professionalId: 'u',
        professionalName: 'Profissional',
        startsAt: '2026-02-01',
        endsAt: '2026-02-02',
        status: 'scheduled',
        version: 1,
      },
    ]);
    await pending;
  });
  expect(result.current.items).toEqual([]);
  spy.mockRestore();
});
