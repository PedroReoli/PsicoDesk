import { useEffect, useState } from 'react';
import { verifySubscription } from '../license';
import styles from '../styles/settings.module.css';

const issuer = import.meta.env.VITE_HEALTHLY_ISSUER_SPKI as string | undefined;
const deviceKey = 'healthly.subscription.device';
const tokenKey = 'healthly.subscription.license';

export function Subscription() {
  const [device, setDevice] = useState('');
  const [active, setActive] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!issuer) return;
    let disposed = false;
    async function load() {
      try {
        const id = localStorage.getItem(deviceKey) ?? crypto.randomUUID();
        localStorage.setItem(deviceKey, id);
        setDevice(id);
        const file = localStorage.getItem(tokenKey);
        if (file && issuer) {
          const info = await verifySubscription(file, id, issuer);
          if (!disposed)
            setActive(
              'Plano ' + info.plan + ' · renovação em ' + info.until.split('-').reverse().join('/'),
            );
        }
      } catch {
        if (!disposed)
          setError(
            'Não foi possível confirmar a assinatura salva. Confira a vigência e a instalação.',
          );
      }
    }
    void load();
    return () => {
      disposed = true;
    };
  }, []);
  async function activate(file: File) {
    if (!issuer || !device) return;
    setBusy(true);
    try {
      if (file.size > 4096) throw new Error();
      const raw = await file.text();
      const info = await verifySubscription(raw, device, issuer);
      localStorage.setItem(tokenKey, raw);
      setActive(
        'Plano ' + info.plan + ' · renovação em ' + info.until.split('-').reverse().join('/'),
      );
      setError('');
    } catch {
      setError('Arquivo recusado. Confira a assinatura, o código da instalação e a vigência.');
    } finally {
      setBusy(false);
    }
  }
  if (!issuer) return null;
  return (
    <section className={styles.card}>
      <div>
        <h2>Assinatura de serviços</h2>
        <p role="status">
          {active || 'Sem assinatura confirmada neste perfil. O uso local continua disponível.'}
        </p>
      </div>
      <div>
        <strong>1. Informe este código ao fornecedor</strong>
        <p>
          <code>{device}</code>
        </p>
      </div>
      <label className={styles.form}>
        2. Selecione o arquivo de licença recebido
        <input
          type="file"
          accept=".json"
          disabled={busy || !device}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void activate(file);
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
