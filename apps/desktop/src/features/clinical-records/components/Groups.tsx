import { useEffect, useRef } from 'react';
import { groupBoard } from '../../../../../api/clinic-web/groups.js';
import '../../../../../api/clinic-web/follow-ups.css';
import { invokeCommand } from '../../../shared/services/tauriClient';
import { useAuthSession } from '../../auth/hooks/useAuthSession';

export function Groups({ patients }: { patients: { id: string; displayName: string }[] }) {
  const host = useRef<HTMLDivElement>(null);
  const { session } = useAuthSession();
  useEffect(() => {
    if (!host.current || !session) return;
    const root = document.createElement('section');
    host.current.replaceChildren(root);
    const args = { sessionToken: session.token };
    groupBoard(root, {
      patients: patients.map((p) => [p.id, p.displayName + ' · ' + p.id.slice(0, 8)]),
      canWrite: !session.localRole || session.localRole.policy.records === 'write',
      list: (before) => invokeCommand('list_groups', { ...args, before }),
      amendments: (sessionId, before) =>
        invokeCommand('list_group_amendments', { ...args, sessionId, before }),
      amend: (sessionId, input) => invokeCommand('amend_group', { ...args, sessionId, input }),
      save: (input) => invokeCommand('record_group', { ...args, input }),
    });
    return () => {
      root.remove();
    };
  }, [session, patients]);
  return <div ref={host} />;
}
