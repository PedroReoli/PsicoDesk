import { useState, type SyntheticEvent } from 'react';
import { Button } from '../../../design-system/primitives/Button';
import { Input } from '../../../design-system/primitives/Input';
import { invokeCommand } from '../../../shared/services/tauriClient';
import type { LocalAccess, LocalModule, LocalLevel } from '../../auth/types/auth.types';
import type { ManagedUser } from '../types/settings.types';
import styles from '../styles/settings.module.css';

const bases = {
  receptionist: 'Recepção',
  psychologist: 'Profissional clínico',
  finance: 'Financeiro',
};
type Base = keyof typeof bases;
export interface Role extends LocalAccess {
  base: Base;
  members: string[];
  version: number;
  id: string | null;
}
const labels = {
  patients: 'Pacientes',
  schedule: 'Agenda',
  records: 'Prontuário',
  documents: 'Documentos',
  finance: 'Financeiro',
};
const modules: Record<Base, LocalModule[]> = {
  receptionist: ['patients', 'schedule', 'documents'],
  psychologist: ['patients', 'schedule', 'records', 'documents'],
  finance: ['finance'],
};
const levels = { none: 'Sem acesso', read: 'Só leitura', write: 'Leitura e escrita' };
function blank(base: Base): Role {
  return {
    base,
    name: '',
    members: [],
    version: 0,
    id: null,
    policy: {
      patients: 'none',
      schedule: 'none',
      records: 'none',
      documents: 'none',
      finance: 'none',
    },
  };
}

export function LocalRoles({
  sessionToken,
  users,
}: {
  sessionToken: string;
  users: ManagedUser[];
}) {
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [draft, setDraft] = useState(() => blank('receptionist'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [destination, setDestination] = useState('');
  const targets = roles?.filter((role) => role.id !== draft.id && role.base === draft.base) ?? [];
  const target = targets.find((role) => role.id === destination);
  const departure = target?.id
    ? { action: 'transfer', id: target.id, version: target.version }
    : destination === 'restore'
      ? { action: 'restore' }
      : null;
  const original = roles?.find((role) => role.id === draft.id);
  const removed = original?.members.filter((id) => !draft.members.includes(id)) ?? [];
  const available = users.filter(
    (user) =>
      user.role === draft.base &&
      !roles?.some((role) => role.id !== draft.id && role.members.includes(user.id)),
  );
  function edit(next: Role) {
    setDraft(next);
    setNotice('');
    setError('');
    setConfirmed(false);
    setDestination('');
  }
  async function request(save: boolean) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const next = await invokeCommand<Role[]>(save ? 'save_local_role' : 'list_local_roles', {
        sessionToken,
        ...(save
          ? { input: { ...draft, ...(removed.length && departure ? { departure } : {}) } }
          : {}),
      });
      setRoles(next);
      edit(
        next.find((role) =>
          draft.id ? role.id === draft.id : save && role.name === draft.name.trim(),
        ) ?? blank('receptionist'),
      );
      if (save)
        setNotice(
          target
            ? `Transferência para ${target.name} concluída. As contas afetadas precisam entrar novamente.`
            : 'Cargo salvo. As contas afetadas precisam entrar novamente.',
        );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao consultar cargos locais.');
    } finally {
      setBusy(false);
    }
  }
  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!removed.length || (departure && confirmed)) void request(true);
  }
  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <div>
          <h2>Cargos locais</h2>
          <p>Defina uma vez o acesso de toda a equipe que compartilha o cargo neste computador.</p>
        </div>
        <Button variant="secondary" disabled={busy} onClick={() => void request(false)}>
          {roles ? 'Recarregar cargos' : 'Gerenciar cargos'}
        </Button>
      </div>
      {roles && (
        <form onSubmit={submit}>
          <fieldset disabled={busy} className={styles.roleEditor}>
            <legend>Acesso por módulo</legend>
            <label>
              Cargo
              <select
                value={draft.id ?? ''}
                onChange={(e) => {
                  edit(roles.find((role) => role.id === e.target.value) ?? blank('receptionist'));
                }}
              >
                <option value="">Criar cargo</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id ?? ''}>
                    {role.name} · {bases[role.base]} ({role.members.length})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Perfil de origem
              <select
                disabled={!!draft.id}
                value={draft.base}
                onChange={(e) => {
                  edit({ ...blank(e.target.value as Base), name: draft.name });
                }}
              >
                {Object.entries(bases).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <Input
              label="Nome do cargo"
              required
              maxLength={80}
              minLength={2}
              value={draft.name}
              onChange={(e) => {
                edit({ ...draft, name: e.target.value });
              }}
            />
            {modules[draft.base].map((module) => (
              <label key={module}>
                {labels[module]}
                <select
                  value={draft.policy[module]}
                  onChange={(e) => {
                    edit({
                      ...draft,
                      policy: { ...draft.policy, [module]: e.target.value as LocalLevel },
                    });
                  }}
                >
                  <option value="none">Sem acesso</option>
                  <option value="read">Só leitura</option>
                  <option value="write">Leitura e escrita</option>
                </select>
              </label>
            ))}
          </fieldset>
          <p>
            Libere pelo menos um módulo. A leitura de documentos mostra o catálogo. Exportar
            documentos e imprimir relatórios clínicos exige escrita. Os vínculos clínicos continuam
            obrigatórios.
          </p>
          <fieldset disabled={busy} className={styles.roleEditor}>
            <legend>Contas do cargo ({draft.members.length})</legend>
            {!available.length && <p>Nenhuma conta disponível com este perfil.</p>}
            {available.map((user) => (
              <label key={user.id}>
                <span>
                  <input
                    type="checkbox"
                    checked={draft.members.includes(user.id)}
                    onChange={(e) => {
                      edit({
                        ...draft,
                        members: e.target.checked
                          ? [...draft.members, user.id]
                          : draft.members.filter((id) => id !== user.id),
                      });
                    }}
                  />{' '}
                  {user.displayName} · @{user.username}
                  {user.status !== 'active' ? ' (inativa)' : ''}
                </span>
              </label>
            ))}
          </fieldset>
          <p>
            Salvar encerra as sessões afetadas. Contas personalizadas ficam sem sincronização móvel
            e perdem o pareamento. Cópias já recebidas no celular permanecem no aparelho.
          </p>
          {!!removed.length && original && (
            <fieldset className={styles.roleEditor} disabled={busy}>
              <legend>Destino das contas desmarcadas ({removed.length})</legend>
              <div className={styles.transfer}>
                <ul>
                  {removed.map((id) => {
                    const member = users.find((user) => user.id === id);
                    return (
                      <li key={id}>
                        {member
                          ? `${member.displayName} · @${member.username}`
                          : 'Conta indisponível. Atualize a lista de usuários.'}
                      </li>
                    );
                  })}
                </ul>
                <label>
                  Destino das contas
                  <select
                    required
                    value={destination}
                    onChange={(e) => {
                      setDestination(e.target.value);
                      setConfirmed(false);
                    }}
                  >
                    <option value="">Escolha como alterar o acesso</option>
                    {targets.map((role) => (
                      <option key={role.id} value={role.id ?? ''}>
                        Transferir para {role.name}
                      </option>
                    ))}
                    <option value="restore">
                      Restaurar perfil integral de {bases[draft.base]}
                    </option>
                  </select>
                </label>
                {!targets.length && (
                  <p>Para transferir, crie antes outro cargo com o mesmo perfil de origem.</p>
                )}
                {departure && (
                  <>
                    <strong>Permissões atuais e futuras</strong>
                    <ul>
                      {modules[draft.base].map((module) => {
                        const before = original.policy[module];
                        const after = target?.policy[module] ?? 'write';
                        return (
                          <li key={module}>
                            {labels[module]} · {levels[before]}{' '}
                            {before === after ? '(sem mudança)' : `→ ${levels[after]}`}
                          </li>
                        );
                      })}
                    </ul>
                    <label>
                      <span>
                        <input
                          type="checkbox"
                          checked={confirmed}
                          onChange={(e) => {
                            setConfirmed(e.target.checked);
                          }}
                        />{' '}
                        {target
                          ? `Confirmo a transferência para ${target.name}.`
                          : 'Confirmo que as contas removidas voltarão a ter todas as permissões do perfil de origem.'}
                      </span>
                    </label>
                  </>
                )}
              </div>
            </fieldset>
          )}
          <Button
            type="submit"
            disabled={
              busy ||
              draft.name.trim().length < 2 ||
              !Object.values(draft.policy).some((l) => l !== 'none') ||
              (!!removed.length && (!confirmed || !departure))
            }
          >
            Salvar cargo
          </Button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
