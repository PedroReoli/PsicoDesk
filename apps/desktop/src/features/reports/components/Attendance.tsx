import { useEffect, useRef } from 'react';
import { attendanceReport } from '../../../../../api/clinic-web/attendance.js';
import '../../../../../api/clinic-web/attendance.css';
import { invokeCommand } from '../../../shared/services/tauriClient';

export function Attendance({ sessionToken }: { sessionToken: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const root = document.createElement('section');
    host.current.replaceChildren(root);
    attendanceReport(root, (range) =>
      invokeCommand('attendance_report', { sessionToken, ...range }),
    );
    return () => {
      root.remove();
    };
  }, [sessionToken]);
  return <div ref={host} />;
}
