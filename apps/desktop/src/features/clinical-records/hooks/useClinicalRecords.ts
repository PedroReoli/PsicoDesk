/* eslint-disable react-hooks/set-state-in-effect -- O efeito dispara uma consulta assíncrona; o estado é atualizado pelo ciclo da operação. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthSession } from '../../auth/hooks/useAuthSession';
import { clinicalRecordsService } from '../services/clinical-records.service';
import type { ClinicalRecord, ClinicalRecordInput } from '../types/clinical-record.types';
export function useClinicalRecords(patientId: string, restricted = false) {
  const { session } = useAuthSession();
  const [records, setRecords] = useState<ClinicalRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const current = ++generation.current;
    setRecords([]);
    if (!session || !patientId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await (
        restricted ? clinicalRecordsService.restrictedList : clinicalRecordsService.list
      )(session.token, patientId);
      if (current === generation.current) setRecords(result);
    } catch (cause) {
      if (current === generation.current)
        setError(cause instanceof Error ? cause.message : 'Acesso ao prontuário não autorizado.');
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [session, patientId, restricted]);
  useEffect(() => {
    void load();
  }, [load]);
  async function create(input: ClinicalRecordInput) {
    if (!session) throw new Error('Sessão expirada.');
    const record = restricted
      ? await clinicalRecordsService.restrictedCreate(session.token, patientId, input.body)
      : await clinicalRecordsService.create(session.token, input);
    setRecords((current) => [record, ...current]);
  }
  async function amend(recordId: string, body: string) {
    if (!session) throw new Error('Sessão expirada.');
    const record = restricted
      ? await clinicalRecordsService.restrictedCreate(session.token, patientId, body, recordId)
      : await clinicalRecordsService.amend(session.token, recordId, { body });
    setRecords((current) => [record, ...current]);
  }
  return { records, loading, error, reload: load, create, amend };
}
