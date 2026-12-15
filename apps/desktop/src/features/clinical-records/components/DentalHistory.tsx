import { useEffect, useRef } from 'react';
import { dentalHistory } from '../../../../../api/clinic-web/odontogram.js';
import type { ClinicalRecord } from '../types/clinical-record.types';

export function DentalHistory({
  records,
  patientId,
}: {
  records: ClinicalRecord[];
  patientId: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    dentalHistory(host, patientId)(records);
    return () => {
      host.replaceChildren();
    };
  }, [records, patientId]);
  return <div ref={ref} className="hl-chart-slot" />;
}
