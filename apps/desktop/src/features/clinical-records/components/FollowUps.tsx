import { useEffect, useRef } from 'react';
import { followUpBoard } from '../../../../../api/clinic-web/follow-ups.js';
import '../../../../../api/clinic-web/follow-ups.css';
import { invokeCommand } from '../../../shared/services/tauriClient';
import { useAuthSession } from '../../auth/hooks/useAuthSession';

export function FollowUps({
  patientId,
  patientName,
  openPatient,
}: {
  patientId: string;
  patientName: string;
  openPatient: (value: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const { session } = useAuthSession();
  useEffect(() => {
    if (!host.current || !session) return;
    const root = document.createElement('section');
    host.current.replaceChildren(root);
    const sessionToken = session.token;
    followUpBoard(root, {
      ...(patientId ? { patientId, patientName } : {}),
      userId: session.user.id,
      canWrite: !session.localRole || session.localRole.policy.records === 'write',
      list: (query) => invokeCommand('list_follow_ups', { sessionToken, query }),
      team: (id) => invokeCommand('follow_up_team', { sessionToken, patientId: id }),
      save: (id, input) =>
        invokeCommand('change_follow_up', { sessionToken, patientId: id, input }),
      openPatient,
    });
    return () => {
      root.remove();
    };
  }, [session, patientId, patientName, openPatient]);
  return <div ref={host} />;
}
