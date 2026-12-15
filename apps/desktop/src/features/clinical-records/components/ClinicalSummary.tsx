import { useEffect, useRef } from 'react';
import { careSummary } from '../../../../../api/clinic-web/summary.js';
import '../../../../../api/clinic-web/follow-ups.css';
import { invokeCommand } from '../../../shared/services/tauriClient';
import { useAuthSession } from '../../auth/hooks/useAuthSession';

export function ClinicalSummary({
  patientId,
  patientName,
}: {
  patientId: string;
  patientName: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const { session } = useAuthSession();
  useEffect(() => {
    if (!host.current || !session) return;
    const root = document.createElement('section');
    host.current.replaceChildren(root);
    const args = { sessionToken: session.token, patientId };
    careSummary(root, {
      patientName,
      canWrite: !session.localRole || session.localRole.policy.records === 'write',
      read: (kind, id) => invokeCommand('care_summary', { ...args, kind, id }),
      save: (input) => invokeCommand('review_summary', { ...args, input }),
    });
    return () => {
      root.remove();
    };
  }, [session, patientId, patientName]);
  return <div ref={host} />;
}
