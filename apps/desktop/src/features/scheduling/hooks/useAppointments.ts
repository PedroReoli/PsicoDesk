/* eslint-disable react-hooks/set-state-in-effect -- O efeito dispara uma consulta assíncrona; o estado é atualizado pelo ciclo da operação. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthSession } from '../../auth/hooks/useAuthSession';
import { schedulingService } from '../services/scheduling.service';
import type {
  Appointment,
  AppointmentInput,
  AppointmentUpdateInput,
} from '../types/appointment.types';
export function weekRange(reference: Date) {
  const start = new Date(reference);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - start.getDay());
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return { from: start.toISOString(), to: end.toISOString() };
}
export function useAppointments(reference: Date) {
  const { session } = useAuthSession();
  const [items, setItems] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const current = ++generation.current;
    setItems([]);
    if (!session) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const range = weekRange(reference);
    try {
      const rows = await schedulingService.list(session.token, range.from, range.to);
      if (current === generation.current) setItems(rows);
    } catch (cause) {
      if (current !== generation.current) return;
      setError(cause instanceof Error ? cause.message : 'Falha ao carregar a agenda.');
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [session, reference]);
  useEffect(() => {
    void load();
  }, [load]);
  async function create(input: AppointmentInput) {
    if (!session) throw new Error('Sessão expirada.');
    const version = generation.current;
    const item = await schedulingService.create(session.token, input);
    if (version !== generation.current) return;
    setItems((current) => [...current, item].sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
  }
  async function update(appointmentId: string, input: AppointmentUpdateInput) {
    if (!session) throw new Error('Sessão expirada.');
    const version = generation.current;
    const item = await schedulingService.updateStatus(session.token, appointmentId, input);
    if (version !== generation.current) return;
    setItems((current) =>
      current
        .map((entry) => (entry.id === item.id ? item : entry))
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    );
  }
  return { items, loading, error, reload: load, create, update };
}
