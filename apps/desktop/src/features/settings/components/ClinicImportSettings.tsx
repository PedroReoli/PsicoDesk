import { useState, type SubmitEvent } from 'react';
import { Button } from '../../../design-system/primitives/Button';
import { Input } from '../../../design-system/primitives/Input';
import { invokeCommand } from '../../../shared/services/tauriClient';
import styles from '../styles/settings.module.css';

export function ClinicImportSettings({ sessionToken }: { sessionToken: string }) {
  const [expanded, setExpanded] = useState(false);
  const [server, setServer] = useState('');
  const [code, setCode] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed) return;
    setBusy(true);
    setError('');
    setDone('');
    try {
      const result = await invokeCommand<{ patients: number; records: number; documents: number }>(
        'send_clinic_import',
        { sessionToken, input: { server, code } },
      );
      setCode('');
      setConfirmed(false);
      setDone(
        `Cópia enviada. Pacientes: ${String(result.patients)}. Prontuários: ${String(result.records)}. Documentos: ${String(result.documents)}.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível enviar a cópia.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <div>
          <h2>Clínica Multi-PC</h2>
          <p>Envie uma cópia inicial para uma clínica compartilhada vazia.</p>
        </div>
        <Button
          variant="ghost"
          onClick={() => {
            setExpanded(!expanded);
          }}
          disabled={busy}
        >
          {expanded ? 'Fechar' : 'Migrar cópia local'}
        </Button>
      </div>
      {expanded && (
        <form onSubmit={submit}>
          <p>
            Gere um código em Equipe e cargos no portal da clínica. Use o endereço HTTPS desse mesmo
            portal.
          </p>
          <Input
            label="Endereço HTTPS da clínica"
            type="url"
            required
            value={server}
            onChange={(event) => {
              setServer(event.target.value);
            }}
            disabled={busy}
          />
          <Input
            label="Código de migração"
            type="password"
            required
            minLength={48}
            maxLength={48}
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
            }}
            disabled={busy}
          />
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => {
                setConfirmed(event.target.checked);
              }}
              disabled={busy}
              required
            />
            {
              ' Confirmo que este endereço pertence à minha clínica e autorizo enviar os dados locais.'
            }
          </label>
          <Button type="submit" disabled={!confirmed} loading={busy}>
            Enviar cópia
          </Button>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          {done && <p role="status">{done}</p>}
        </form>
      )}
    </section>
  );
}
