/* eslint-disable react-hooks/set-state-in-effect -- O efeito dispara uma consulta assíncrona; o estado é atualizado pelo ciclo da operação. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthSession } from '../../auth/hooks/useAuthSession';
import { financeService } from '../services/finance.service';
import type { Charge, ChargeInput, ChargeStatus, PaymentInput } from '../types/finance.types';
export function useCharges(status?: ChargeStatus) {
  const { session } = useAuthSession();
  const [charges, setCharges] = useState<Charge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const revision = useRef(0);
  const load = useCallback(async () => {
    if (!session) return;
    const current = ++revision.current;
    setLoading(true);
    setError(null);
    try {
      const rows = await financeService.list(session.token, status);
      if (current === revision.current) setCharges(rows);
    } catch (cause) {
      if (current === revision.current)
        setError(cause instanceof Error ? cause.message : 'Falha ao carregar lançamentos.');
    } finally {
      if (current === revision.current) setLoading(false);
    }
  }, [session, status]);
  useEffect(() => {
    void load();
  }, [load]);
  async function create(input: ChargeInput) {
    if (!session) throw new Error('Sessão expirada.');
    await financeService.create(session.token, input);
    await load();
  }
  async function registerPayment(chargeId: string, input: PaymentInput) {
    if (!session) throw new Error('Sessão expirada.');
    await financeService.registerPayment(session.token, chargeId, input);
    await load();
  }
  return { charges, loading, error, reload: load, create, registerPayment };
}
