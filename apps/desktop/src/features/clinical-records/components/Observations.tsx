import { useEffect, useRef } from 'react';
import { observationBoard } from '../../../../../api/clinic-web/observations.js';
import '../../../../../api/clinic-web/follow-ups.css';
import { invokeCommand } from '../../../shared/services/tauriClient';
import { useAuthSession } from '../../auth/hooks/useAuthSession';

export function Observations({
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
    observationBoard(root, {
      patientName,
      canWrite: !session.localRole || session.localRole.policy.records === 'write',
      list: (before) => invokeCommand('list_observations', { ...args, before }),
      save: (input) => invokeCommand('record_observation', { ...args, input }),
    });
    return () => {
      root.remove();
    };
  }, [session, patientId, patientName]);
  return <div ref={host} />;
}
