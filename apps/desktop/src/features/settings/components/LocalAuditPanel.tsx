import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../../design-system/primitives/Button';
import { settingsService } from '../services/settings.service';
import type { AuditResult } from '../types/settings.types';
import styles from '../styles/settings.module.css';

const results = { success: 'Concluído', denied: 'Negado', failure: 'Falhou' } as const;
const actions: Partial<Record<string, string>> = {
  'appointment.created': 'Agendamento criado',
  'appointment.status_updated': 'Agendamento atualizado',
  'audit.read': 'Trilha consultada',
  'auth.login': 'Tentativa de entrada',
  'auth.logout': 'Saída do aplicativo',
  'auth.password_recovery': 'Recuperação de acesso',
  'auth.recovery_code_rotated': 'Código de recuperação gerado',
  'backup.created': 'Cópia local criada',
  'backup.portable_exported': 'Cópia portátil exportada',
  'backup.portable_restore': 'Restauração portátil',
  'backup.restore_requested': 'Restauração solicitada',
  'bootstrap.completed': 'Primeira configuração',
  'charge.created': 'Cobrança criada',
  'clinical_record.amended': 'Adendo registrado',
  'clinical_record.created': 'Prontuário registrado',
  'report.listed': 'Relatórios clínicos consultados',
  'report.print_requested': 'Impressão de minuta solicitada',
  'restricted.listed': 'Anotações restritas consultadas',
  'clinical_records.access': 'Tentativa de acesso ao prontuário',
  'clinical_records.read': 'Prontuário consultado',
  'document.export_failed': 'Erro na exportação do documento',
  'document.export_requested': 'Exportação de documento solicitada',
  'document.exported': 'Documento exportado',
  'document.generated': 'Documento gerado',
  'patient.created': 'Paciente cadastrado',
  'patient.updated': 'Cadastro atualizado',
  'local_role.transferred': 'Contas transferidas entre cargos',
  'local_role.restored': 'Acesso integral do perfil restaurado',
  'local_role.saved': 'Cargo local salvo',
  'local_role.assigned': 'Cargo atribuído no cadastro',
  'local_role.manage': 'Gestão de cargos locais',
  'local_role.read': 'Leitura bloqueada pelo cargo',
  'local_role.write': 'Alteração bloqueada pelo cargo',
  'sync.pairing.retired': 'Pareamento móvel encerrado',
  'payment.registered': 'Recebimento lançado',
  'setting.updated': 'Preferência atualizada',
  'sync.batch_applied': 'Lote de sincronização aplicado',
  'sync.completed': 'Sincronização concluída',
  'sync.config_updated': 'Sincronização configurada',
  'sync.started': 'Sincronização iniciada',
  'sync.stopped': 'Sincronização interrompida',
  'user.created': 'Usuário criado',
  'user.status_updated': 'Situação do usuário alterada',
};

export function LocalAuditPanel({
  sessionToken,
  userId,
}: {
  sessionToken: string;
  userId: string;
}) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<AuditResult | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const history = useInfiniteQuery({
    queryKey: ['local-audit', userId, result, patientId],
    queryFn: ({ pageParam }) =>
      settingsService.listAudit(sessionToken, pageParam, result, patientId),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: open,
    gcTime: 0,
    retry: false,
  });
  const events = history.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <section className={styles.card} aria-labelledby="local-audit-title">
      <div className={styles.cardHeader}>
        <div>
          <h2 id="local-audit-title">Auditoria deste computador</h2>
          <p>Consulte quem realizou uma ação, quando ocorreu e qual foi o resultado.</p>
        </div>
        <Button
          variant="secondary"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {open ? 'Fechar auditoria' : 'Ver auditoria'}
        </Button>
      </div>
      {open && (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const value = reference.trim().toLowerCase();
              if (value && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value)) {
                setError('Use o identificador exibido em Pacientes.');
                return;
              }
              setError('');
              setPatientId(value || null);
            }}
          >
            <label>
              Identificador do paciente
              <input
                autoComplete="off"
                value={reference}
                onChange={(event) => {
                  setReference(event.target.value);
                }}
              />
            </label>
            <Button type="submit">Filtrar por paciente</Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setReference('');
                setPatientId(null);
                setError('');
              }}
            >
              Limpar paciente
            </Button>
            {error && <p role="alert">{error}</p>}
            {patientId && <p>Paciente · {patientId}</p>}
          </form>
          <fieldset className={styles.choiceGroup}>
            <legend>Resultado</legend>
            <div>
              <Button
                variant="ghost"
                aria-pressed={result === null}
                onClick={() => {
                  setResult(null);
                }}
              >
                Todos
              </Button>
              {(Object.entries(results) as [AuditResult, string][]).map(([key, label]) => (
                <Button
                  key={key}
                  variant="ghost"
                  aria-pressed={result === key}
                  onClick={() => {
                    setResult(key);
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
          </fieldset>
          {history.isPending && <p role="status">Carregando auditoria…</p>}
          {history.isError && <p role="alert">{history.error.message}</p>}
          {history.isSuccess && !events.length && <p>Nenhum evento neste filtro.</p>}
          {!!events.length && (
            <div className={styles.backups}>
              {events.map((event) => (
                <article key={event.id}>
                  <div>
                    <strong>{actions[event.action] ?? event.action}</strong>
                    <p>
                      {event.actorName ?? 'Sistema'} ·{' '}
                      {new Date(event.createdAt).toLocaleString('pt-BR')}
                    </p>
                  </div>
                  <span>{results[event.result]}</span>
                </article>
              ))}
            </div>
          )}
          <div className={styles.userActions}>
            <Button
              variant="ghost"
              disabled={history.isFetching}
              onClick={() => {
                void history.refetch();
              }}
            >
              Atualizar
            </Button>
            {history.hasNextPage && (
              <Button
                variant="secondary"
                loading={history.isFetchingNextPage}
                onClick={() => {
                  void history.fetchNextPage();
                }}
              >
                Ver mais eventos
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
