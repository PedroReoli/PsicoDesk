import { useEffect, useState } from 'react';
import { Button } from '../../../design-system/primitives/Button';
import { invokeCommand } from '../../../shared/services/tauriClient';
import { useDirectoryOptions } from '../../../shared/hooks/useDirectoryOptions';
import styles from '../styles/patients.module.css';

export function CareTeam({
  patientId,
  sessionToken,
  close,
}: {
  patientId: string;
  sessionToken: string;
  close: () => void;
}) {
  const directory = useDirectoryOptions('professionals');
  const [initial, setInitial] = useState<string[] | null>(null);
  const [members, setMembers] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void invokeCommand<string[]>('patient_care_team', { patientId, sessionToken })
      .then((ids) => {
        if (active) {
          setInitial(ids);
          setMembers(ids);
        }
      })
      .catch(() => {
        if (active) setError('Falha ao carregar os vínculos.');
      });
    return () => {
      active = false;
    };
  }, [patientId, sessionToken]);
  async function save() {
    if (!initial) return;
    setBusy(true);
    try {
      await invokeCommand('update_patient_care_team', {
        sessionToken,
        patientId,
        expected: initial,
        members,
      });
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao salvar a equipe.');
    } finally {
      setBusy(false);
    }
  }
  const unavailable =
    initial?.filter((id) => !directory.options.some((person) => person.id === id)) ?? [];
  return (
    <section className={styles.form}>
      <p>
        Os profissionais selecionados terão acesso ao histórico clínico e aos documentos deste
        paciente. Alterar a equipe exige revisar os pareamentos móveis afetados.
      </p>
      {initial &&
        !directory.loading &&
        !directory.error &&
        [
          ...directory.options,
          ...unavailable.map((id) => ({
            id,
            displayName: 'Profissional inativo · ' + id,
            professionalRegistration: null,
          })),
        ].map((person) => (
          <label key={person.id}>
            <input
              type="checkbox"
              checked={members.includes(person.id)}
              disabled={busy}
              onChange={(event) => {
                setMembers(
                  event.target.checked
                    ? [...members, person.id]
                    : members.filter((id) => id !== person.id),
                );
              }}
            />{' '}
            {person.displayName} {person.professionalRegistration}
          </label>
        ))}
      {(error || directory.error) && <p role="alert">{error || directory.error}</p>}
      <Button
        disabled={!initial || directory.loading || Boolean(directory.error)}
        loading={busy}
        onClick={() => void save()}
      >
        Salvar equipe
      </Button>
    </section>
  );
}
