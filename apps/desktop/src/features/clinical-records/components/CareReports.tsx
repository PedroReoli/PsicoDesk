import { useEffect, useRef } from 'react';
import { reportWorkspace } from '../../../../../api/clinic-web/reports.js';
import '../../../../../api/clinic-web/reports.css';
import { invokeCommand } from '../../../shared/services/tauriClient';
import { useAuthSession } from '../../auth/hooks/useAuthSession';

export function CareReports({ patientId }: { patientId: string }) {
  const host = useRef<HTMLDivElement>(null);
  const { session } = useAuthSession();
  useEffect(() => {
    if (!host.current || !session) return;
    const root = document.createElement('section');
    host.current.replaceChildren(root);
    const args = { sessionToken: session.token, patientId };
    const registration = session.user.professionalRegistration ?? '';
    const discipline = registration.includes(' · ') ? registration.split(' · ')[0] : 'Psicologia';
    reportWorkspace(root, {
      discipline: discipline ?? null,
      canWrite: !session.localRole || session.localRole.policy.records === 'write',
      consents: (before) => invokeCommand('list_consents', { ...args, before }),
      list: (before) => invokeCommand('list_care_reports', { ...args, before }),
      save: (input) => invokeCommand('change_care_report', { ...args, input }),
      print: (id) => invokeCommand('print_care_report', { ...args, id }),
    });
    return () => {
      root.remove();
    };
  }, [session, patientId]);
  return <div ref={host} />;
}
