import { useState, type SyntheticEvent } from 'react';
import { nursingCategories } from '../../../../../api/clinic-web/care.js';
import { Button } from '../../../design-system/primitives/Button';
import type { ManagedUser } from '../types/settings.types';
import styles from '../styles/settings.module.css';

export function NursingCategory({
  user,
  save,
}: {
  user: ManagedUser;
  save: (userId: string, expected: string, category: string) => Promise<void>;
}) {
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const registration = user.professionalRegistration;
  const current = registration?.split(' · ')[0];
  if (
    user.role !== 'psychologist' ||
    !registration ||
    !current ||
    !(current === 'Enfermagem' || nursingCategories.includes(current))
  )
    return null;
  const expected = registration;
  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target || busy) return;
    setBusy(true);
    setError('');
    try {
      await save(user.id, expected, target);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao atualizar a categoria.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className={styles.nursing}>
      <summary>
        {current === 'Enfermagem'
          ? 'Definir categoria de enfermagem'
          : 'Alterar categoria de enfermagem'}
      </summary>
      <form onSubmit={submit}>
        <label>
          Nova categoria de {user.displayName}
          <select
            value={target}
            required
            disabled={busy}
            onChange={(event) => {
              setTarget(event.target.value);
            }}
          >
            <option value="">Selecione a categoria</option>
            {nursingCategories
              .filter((area) => area !== current)
              .map((area) => (
                <option key={area}>{area}</option>
              ))}
          </select>
        </label>
        <p>
          Confira o registro no Coren e peça à pessoa que salve o trabalho. A alteração mantém a
          identificação e encerra a sessão local dela.
        </p>
        <Button type="submit" disabled={!target} loading={busy}>
          Confirmar categoria
        </Button>
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  );
}
