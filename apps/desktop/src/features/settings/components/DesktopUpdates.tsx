import { useEffect, useState } from 'react';
import { Button } from '../../../design-system/primitives/Button';
import { invokeCommand } from '../../../shared/services/tauriClient';
import styles from '../styles/settings.module.css';

const autoKey = 'healthly.update.auto';
const enabled = import.meta.env.VITE_HEALTHLY_UPDATER === '1';
let lastChecked = 0;
let latest: Promise<string | null> | undefined;

export function UpdateNotice({ sessionToken }: { sessionToken: string }) {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || localStorage.getItem(autoKey) !== '1') return;
    let mounted = true;
    if (!latest || Date.now() - lastChecked >= 86400000) {
      lastChecked = Date.now();
      latest = invokeCommand<string | null>('desktop_update', {
        sessionToken,
        expectedVersion: null,
      }).catch(() => null);
    }
    void latest.then((value) => {
      if (mounted) setVersion(value);
    });
    return () => {
      mounted = false;
    };
  }, [sessionToken]);
  if (!version) return null;
  return (
    <aside className={styles.card} role="status">
      Versão {version} disponível. Acesse Configurações para revisar e instalar.
    </aside>
  );
}

export function DesktopUpdates({ sessionToken }: { sessionToken: string }) {
  const [version, setVersion] = useState<string | null>(null);
  const [automatic, setAutomatic] = useState(
    () => enabled && localStorage.getItem(autoKey) === '1',
  );
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  async function check(expectedVersion: string | null) {
    setLoading(true);
    setMessage(expectedVersion ? 'Baixando e verificando assinatura…' : 'Consultando versões…');
    try {
      const result = await invokeCommand<string | null>('desktop_update', {
        sessionToken,
        expectedVersion,
      });
      setVersion(result);
      setMessage(
        !result
          ? 'Nenhuma atualização disponível.'
          : expectedVersion
            ? 'Instalador iniciado.'
            : 'Versão ' +
              result +
              ' disponível. Salve o trabalho e confira o backup antes de instalar. O aplicativo será fechado.',
      );
    } catch (error) {
      setVersion(null);
      setMessage(
        error instanceof Error ? error.message : 'Não foi possível consultar a atualização.',
      );
    } finally {
      setLoading(false);
    }
  }
  if (import.meta.env.VITE_HEALTHLY_UPDATER !== '1') return null;
  return (
    <section className={styles.card}>
      <div>
        <h2>Atualização do Healthly</h2>
        <p>Conecte-se à internet para consultar o canal de versões assinadas.</p>
        <p role="status">{message}</p>
      </div>
      <label>
        <input
          type="checkbox"
          checked={automatic}
          onChange={(event) => {
            localStorage.setItem(autoKey, event.target.checked ? '1' : '0');
            latest = undefined;
            setAutomatic(event.target.checked);
          }}
        />{' '}
        Consultar automaticamente ao abrir a visão geral neste computador
      </label>
      <div className={styles.setting}>
        <Button loading={loading} onClick={() => void check(version)}>
          {version ? 'Instalar versão ' + version : 'Procurar atualização'}
        </Button>
        {version && (
          <Button
            variant="secondary"
            disabled={loading}
            onClick={() => {
              setVersion(null);
              setMessage('');
            }}
          >
            Agora não
          </Button>
        )}
      </div>
    </section>
  );
}
