import { disciplines } from '../../../../../api/clinic-web/care.js';
import { invokeCommand } from '../../../shared/services/tauriClient';
import type { Role } from './LocalRoles';
import { useEffect, useState, type SyntheticEvent } from 'react';
import { Button } from '../../../design-system/primitives/Button';
import { Input } from '../../../design-system/primitives/Input';
import type { CreateUserInput, ManagedUserRole } from '../types/settings.types';
import styles from '../styles/settings.module.css';
export function UserForm({
  onSubmit,
  ownerToken,
}: {
  ownerToken?: string | undefined;
  onSubmit: (input: CreateUserInput) => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<ManagedUserRole>('psychologist');
  const [area, setArea] = useState('Psicologia');
  const [registration, setRegistration] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roles, setRoles] = useState<Role[] | null>(ownerToken ? null : []);
  const [choice, setChoice] = useState('');
  useEffect(() => {
    if (!ownerToken) return;
    let active = true;
    void invokeCommand<Role[]>('list_local_roles', { sessionToken: ownerToken })
      .then((rows) => {
        if (active) setRoles(rows);
      })
      .catch(() => {
        if (active) setError('Falha ao carregar cargos. Reabra o cadastro para tentar novamente.');
      });
    return () => {
      active = false;
    };
  }, [ownerToken]);
  const eligible = roles?.filter((item) => item.base === role) ?? [];
  const selected = eligible.find((item) => item.id === choice);
  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!roles || (eligible.length && choice !== 'default' && !selected?.id)) return;
    if (role === 'psychologist' && !registration.trim()) {
      setError('Informe o registro ou a qualificação profissional.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        ...(selected?.id ? { localRole: { id: selected.id, version: selected.version } } : {}),
        displayName,
        username,
        password,
        role,
        professionalRegistration:
          role === 'psychologist' ? [area, registration.trim()].join(' · ') : undefined,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao criar usuário.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={styles.form} onSubmit={submit}>
      <Input
        label="Nome de exibição"
        value={displayName}
        onChange={(event) => {
          setDisplayName(event.target.value);
        }}
        required
      />
      <Input
        label="Usuário"
        value={username}
        onChange={(event) => {
          setUsername(event.target.value);
        }}
        required
      />
      <Input
        label="Senha temporária"
        type="password"
        minLength={12}
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
        required
      />
      <fieldset className={styles.choiceGroup}>
        <legend>Perfil</legend>
        <div role="radiogroup" aria-label="Perfil do usuário">
          {(
            [
              ['psychologist', 'Profissional clínico'],
              ['receptionist', 'Recepção'],
              ['finance', 'Financeiro'],
              ['admin', 'Administrador'],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              type="button"
              variant={role === value ? 'primary' : 'ghost'}
              role="radio"
              aria-checked={role === value}
              onClick={() => {
                setRole(value);
                setChoice('');
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      </fieldset>
      {eligible.length > 0 && (
        <label>
          Cargo local
          <select
            required
            value={choice}
            onChange={(event) => {
              setChoice(event.target.value);
            }}
          >
            <option value="">Escolha o acesso inicial</option>
            {eligible.map((item) => (
              <option key={item.id} value={item.id ?? ''}>
                {item.name}
              </option>
            ))}
            <option value="default">Todas as permissões do perfil de origem</option>
          </select>
        </label>
      )}
      {selected && (
        <p>
          Esta conta usará as restrições do cargo desde o primeiro acesso e ficará sem sincronização
          móvel.
        </p>
      )}
      {role === 'psychologist' && (
        <>
          <label>
            Área de atuação
            <select
              value={area}
              onChange={(event) => {
                setArea(event.target.value);
              }}
            >
              {disciplines
                .filter((name) => name !== 'Enfermagem')
                .map((name) => (
                  <option key={name}>{name}</option>
                ))}
            </select>
          </label>
          <Input
            label="Registro profissional, UF e especialidade ou qualificação de origem"
            maxLength={120}
            pattern=".*\S.*"
            value={registration}
            onChange={(event) => {
              setRegistration(event.target.value);
            }}
            required
          />
        </>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <Button
        type="submit"
        disabled={!roles || (eligible.length > 0 && !choice)}
        loading={busy}
        fullWidth
      >
        Criar usuário
      </Button>
    </form>
  );
}
