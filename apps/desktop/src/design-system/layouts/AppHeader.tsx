import type { LocalAccess } from '../../features/auth/types/auth.types';
import { useEffect, useRef, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';

import {
  getNavigationItem,
  canViewNavigationItem,
  primaryNavigation,
  settingsNavigation,
  type NavigationRole,
} from '../../shared/constants/navigation';
import { Badge } from '../primitives/Badge';
import { Button } from '../primitives/Button';
import { Icon } from '../primitives/Icon';
import styles from './AppHeader.module.css';

interface AppHeaderProps {
  userRole: NavigationRole;
  localRole?: LocalAccess | undefined;
  userDisplayName: string;
  onLogout: () => Promise<void>;
}

export function AppHeader({ localRole, userRole, userDisplayName, onLogout }: AppHeaderProps) {
  const [search, setSearch] = useState('');
  const [show, setShow] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const firstResult = useRef<HTMLAnchorElement>(null);
  const normalize = (text: string) =>
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('pt-BR');
  const matches = [...primaryNavigation, settingsNavigation].filter(
    (item) =>
      canViewNavigationItem(userRole, item.path, localRole) &&
      normalize(item.label + ' ' + item.description).includes(normalize(search.trim())),
  );
  function close() {
    setSearch('');
    setShow(false);
  }
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setShow(true);
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('keydown', shortcut);
    };
  }, []);
  useEffect(() => {
    if (show) input.current?.focus();
  }, [show]);
  const { pathname } = useLocation();
  const current = getNavigationItem(pathname);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('healthly-theme') ?? 'auto';
    } catch {
      return 'auto';
    }
  });
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    function apply() {
      document.documentElement.dataset.theme =
        theme === 'auto' ? (media.matches ? 'dark' : 'light') : theme;
    }
    apply();
    media.addEventListener('change', apply);
    return () => {
      media.removeEventListener('change', apply);
      delete document.documentElement.dataset.theme;
    };
  }, [theme]);

  return (
    <header className={styles.header}>
      <div className={styles.location}>
        <span className={styles.kicker}>Healthly</span>
        <strong>{current?.label ?? 'Área de trabalho'}</strong>
      </div>
      <div className={styles.actions}>
        <select
          aria-label="Tema"
          value={theme}
          onChange={(event) => {
            const value = event.target.value;
            setTheme(value);
            try {
              localStorage.setItem('healthly-theme', value);
            } catch {
              /* Preferência temporária. */
            }
          }}
        >
          <option value="auto">Sistema</option>
          <option value="light">Claro</option>
          <option value="dark">Escuro</option>
        </select>
        <Badge tone="success">
          <span className={styles.statusDot} /> Modo local
        </Badge>
        <span className={styles.userName}>{userDisplayName}</span>
        <div
          className={styles.finder}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) close();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              close();
              trigger.current?.focus();
            }
          }}
        >
          <button
            ref={trigger}
            className={styles.trigger}
            type="button"
            aria-label="Buscar módulo"
            aria-expanded={show}
            aria-keyshortcuts="Control+k Meta+k"
            onClick={() => {
              if (show) close();
              else setShow(true);
            }}
          >
            <Icon name="search" size={18} />
            <span>Buscar módulo</span>
            <kbd>Ctrl K</kbd>
          </button>
          {show && (
            <section className={styles.results} aria-label="Acesso rápido">
              <input
                ref={input}
                type="search"
                aria-label="Nome do módulo"
                placeholder="Ir para…"
                value={search}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    firstResult.current?.focus();
                  }
                  if (event.key === 'Enter' && search.trim()) {
                    event.preventDefault();
                    firstResult.current?.click();
                  }
                }}
                onChange={(event) => {
                  setSearch(event.target.value);
                }}
              />
              {matches.map((item, index) => (
                <Link
                  ref={index === 0 ? firstResult : null}
                  to={item.path}
                  key={item.path}
                  onClick={() => {
                    close();
                    trigger.current?.focus();
                  }}
                >
                  <Icon name={item.icon} size={18} />
                  {item.label}
                </Link>
              ))}
              {!matches.length && <p role="status">Nenhum módulo encontrado.</p>}
            </section>
          )}
        </div>
        <Button variant="secondary" size="sm" onClick={onLogout}>
          Sair
        </Button>
      </div>
    </header>
  );
}
