import type { LocalAccess } from '../../features/auth/types/auth.types';
import { useState } from 'react';
import { Outlet } from 'react-router-dom';

import type { NavigationRole } from '../../shared/constants/navigation';
import { AppHeader } from './AppHeader';
import { ContentArea } from './ContentArea';
import { Sidebar } from './Sidebar';
import styles from './AppShell.module.css';

interface AppShellProps {
  userDisplayName: string;
  userRole: NavigationRole;
  localRole?: LocalAccess | undefined;
  onLogout: () => Promise<void>;
}

export function AppShell({ localRole, userDisplayName, userRole, onLogout }: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#main-content">
        Pular para o conteúdo
      </a>
      <Sidebar
        collapsed={collapsed}
        userDisplayName={userDisplayName}
        localRole={localRole}
        userRole={userRole}
        onToggle={() => {
          setCollapsed((value) => !value);
        }}
      />
      <div className={styles.workspace}>
        <AppHeader
          localRole={localRole}
          userRole={userRole}
          userDisplayName={userDisplayName}
          onLogout={onLogout}
        />
        <ContentArea>
          <Outlet />
        </ContentArea>
      </div>
    </div>
  );
}
