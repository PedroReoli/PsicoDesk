import { useAuthSession } from '../../auth/hooks/useAuthSession';
import { AmendmentContext } from '../components/AmendmentContext';
import { DentalHistory } from '../components/DentalHistory';
import { ClinicalSummary } from '../components/ClinicalSummary';
import { Groups } from '../components/Groups';
import { Consents } from '../components/Consents';
import { Observations } from '../components/Observations';
import { FollowUps } from '../components/FollowUps';
import { historyEntry, historyFilter } from '../../../../../api/clinic-web/history-filter.js';
import { useCallback, useState, useMemo, useRef, useEffect } from 'react';
import { PageHeader } from '../../../design-system/composites/PageHeader';
import { RightPanel } from '../../../design-system/composites/RightPanel';
import { EmptyState } from '../../../design-system/composites/EmptyState';
import { Button } from '../../../design-system/primitives/Button';
import { Badge } from '../../../design-system/primitives/Badge';
import { OptionPicker } from '../../../shared/components/OptionPicker';
import { useDirectoryOptions } from '../../../shared/hooks/useDirectoryOptions';
import { CareReports } from '../components/CareReports';
import { ClinicalRecordForm } from '../components/ClinicalRecordForm';
import { useClinicalRecords } from '../hooks/useClinicalRecords';
import styles from '../styles/clinical-records.module.css';
export default function ClinicalRecordsPage() {
  const patients = useDirectoryOptions('patients');
  const [patientId, setPatientId] = useState('');
  const [restricted, setRestricted] = useState(false);
  const [reports, setReports] = useState(false);
  const [follow, setFollow] = useState<
    'team' | 'patient' | 'groups' | 'consents' | 'observations' | null
  >(null);
  const openPatient = useCallback((id: string) => {
    setPatientId(id);
    setRestricted(false);
    setFollow(null);
  }, []);
  if (follow)
    return (
      <section className={styles.page}>
        <div>
          <Button
            variant="ghost"
            onClick={() => {
              setFollow(null);
            }}
          >
            Voltar ao prontuário
          </Button>
        </div>
        {follow === 'groups' ? (
          <Groups patients={patients.options} />
        ) : follow === 'consents' ? (
          <Consents
            patientId={patientId}
            patientName={
              patients.options.find((item) => item.id === patientId)?.displayName ?? patientId
            }
          />
        ) : follow === 'observations' ? (
          <Observations
            patientId={patientId}
            patientName={
              patients.options.find((item) => item.id === patientId)?.displayName ?? patientId
            }
          />
        ) : (
          <FollowUps
            patientId={follow === 'patient' ? patientId : ''}
            patientName={
              patients.options.find((item) => item.id === patientId)?.displayName ?? patientId
            }
            openPatient={openPatient}
          />
        )}
      </section>
    );
  if (reports && patientId)
    return (
      <section className={styles.page}>
        <PageHeader
          eyebrow="Relatórios clínicos"
          title={patients.options.find((item) => item.id === patientId)?.displayName ?? 'Paciente'}
          description="As minutas ficam na conta do autor e nos backups locais."
          actions={
            <Button
              variant="ghost"
              onClick={() => {
                setReports(false);
              }}
            >
              Voltar ao prontuário
            </Button>
          }
        />
        <CareReports patientId={patientId} />
      </section>
    );
  return (
    <History
      openFollow={setFollow}
      openReports={() => {
        setReports(true);
      }}
      key={patientId + String(restricted)}
      patientId={patientId}
      patients={patients}
      restricted={restricted}
      switchView={() => {
        setRestricted(!restricted);
      }}
      selectPatient={(value) => {
        setPatientId(value);
        setRestricted(false);
      }}
    />
  );
}

function History({
  openFollow,
  openReports,
  patientId,
  patients,
  restricted,
  switchView,
  selectPatient,
}: {
  patientId: string;
  openFollow: (scope: 'team' | 'patient' | 'groups' | 'consents' | 'observations') => void;
  openReports: () => void;
  patients: ReturnType<typeof useDirectoryOptions>;
  restricted: boolean;
  switchView: () => void;
  selectPatient: (value: string) => void;
}) {
  const { session } = useAuthSession();
  const canWrite =
    !!session && (!session.localRole || session.localRole.policy.records === 'write');
  const [query, setQuery] = useState('');
  const [author, setAuthor] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [kind, setKind] = useState('');
  function clearFilters() {
    setQuery('');
    setAuthor('');
    setFrom('');
    setTo('');
    setKind('');
  }
  const [panel, setPanel] = useState<'new' | 'amend' | null>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!patientId || panel) return;
    function shortcut(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        !event.ctrlKey ||
        !event.shiftKey ||
        event.key.toLowerCase() !== 'f' ||
        document.querySelector('dialog[open], [role="dialog"], [aria-modal="true"]')
      )
        return;
      event.preventDefault();
      search.current?.focus();
    }
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('keydown', shortcut);
    };
  }, [patientId, panel]);
  const [selected, setSelected] = useState<string | null>(null);
  const { records, loading, error, reload, create, amend } = useClinicalRecords(
    patientId,
    restricted,
  );
  const index = useMemo(
    () =>
      records
        .filter((record) => record.patientId === patientId)
        .map((record) => ({ record, entry: historyEntry(record) })),
    [records, patientId],
  );
  const byId = useMemo(() => new Map(index.map(({ record }) => [record.id, record])), [index]);
  const filter = historyFilter({ query, author, from, to, kind });
  const visible = index.filter(({ entry }) => filter.matches(entry)).map(({ record }) => record);
  return (
    <section className={styles.page}>
      <PageHeader
        eyebrow={canWrite ? 'Acesso restrito' : 'Somente leitura'}
        title={restricted ? 'Minhas anotações restritas' : 'Prontuário'}
        description={
          restricted
            ? 'Somente sua conta com vínculo ativo pode consultar estas anotações no aplicativo. Elas ficam nos backups locais e não são transferidas ao portal ou celular. Registre também no prontuário o necessário para o cuidado.'
            : 'A equipe vinculada com permissão de leitura pode consultar estas evoluções.'
        }
        actions={
          <>
            {patientId && (
              <Button
                variant="secondary"
                aria-keyshortcuts="Control+Shift+F"
                onClick={() => search.current?.focus()}
              >
                Buscar no histórico <kbd>Ctrl Shift F</kbd>
              </Button>
            )}
            <Button
              disabled={!patientId || !canWrite}
              onClick={() => {
                setPanel('new');
              }}
            >
              {restricted ? 'Nova anotação restrita' : 'Nova evolução'}
            </Button>
          </>
        }
      />
      <div className={styles.patientSearch}>
        <OptionPicker
          label="Paciente"
          options={patients.options}
          value={patientId}
          onChange={(value) => {
            selectPatient(value);
            setPanel(null);
            setSelected(null);
            clearFilters();
          }}
          loading={patients.loading}
          error={patients.error}
          required
        />
      </div>
      {patientId && !restricted && (
        <ClinicalSummary
          key={patientId}
          patientId={patientId}
          patientName={
            patients.options.find((item) => item.id === patientId)?.displayName ?? patientId
          }
        />
      )}
      <div className={styles.shortcuts}>
        {!restricted && (
          <div role="group" aria-label="Equipe">
            <strong>Equipe</strong>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                openFollow('team');
              }}
            >
              Pendências da equipe
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                openFollow('groups');
              }}
            >
              Atendimentos em grupo
            </Button>
          </div>
        )}
        {patientId && (
          <div role="group" aria-label="Paciente selecionado">
            <strong>Paciente</strong>
            {!restricted && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    openFollow('patient');
                  }}
                >
                  Acompanhamento deste paciente
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    openFollow('observations');
                  }}
                >
                  Medidas de acompanhamento
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    openFollow('consents');
                  }}
                >
                  Consentimentos
                </Button>
                <Button size="sm" variant="ghost" onClick={openReports}>
                  Meus relatórios clínicos
                </Button>
              </>
            )}
            <Button size="sm" variant="secondary" onClick={switchView}>
              {restricted ? 'Voltar ao prontuário compartilhado' : 'Minhas anotações restritas'}
            </Button>
          </div>
        )}
      </div>
      {patientId && (
        <div className={styles.filters}>
          <label className={styles.label}>
            Pesquisar por profissional, data, instrumento ou texto
            <input
              ref={search}
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
            />
          </label>
          {!restricted && (
            <label className={styles.label}>
              Profissional responsável
              <input
                value={author}
                onChange={(event) => {
                  setAuthor(event.target.value);
                }}
              />
            </label>
          )}
          <label className={styles.label}>
            Registrado a partir de
            <input
              type="date"
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
              }}
            />
          </label>
          <label className={styles.label}>
            Registrado até
            <input
              type="date"
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
              }}
            />
          </label>
          <label className={styles.label}>
            Tipo de lançamento
            <select
              value={kind}
              onChange={(event) => {
                setKind(event.target.value);
              }}
            >
              <option value="">Todos</option>
              <option value="original">Registros originais</option>
              <option value="amendment">Adendos</option>
            </select>
          </label>
          <Button variant="secondary" onClick={clearFilters}>
            Limpar filtros
          </Button>
        </div>
      )}
      {patientId && filter.invalid && (
        <p role="alert">A data inicial deve ser anterior ou igual à data final.</p>
      )}
      {patientId && !restricted && !loading && !error && records.length > 0 && (
        <DentalHistory patientId={patientId} records={records} />
      )}
      {!patientId ? (
        <EmptyState
          title="Selecione um paciente"
          description="O conteúdo clínico só é carregado após autorização do backend local."
        />
      ) : loading ? (
        <div className={styles.state}>Carregando prontuário…</div>
      ) : error ? (
        <div className={styles.state}>
          <p role="alert">{error}</p>
          <Button onClick={() => void reload()}>Tentar novamente</Button>
        </div>
      ) : records.length === 0 ? (
        <EmptyState
          title={restricted ? 'Sem anotações restritas' : 'Prontuário sem registros'}
          description={
            restricted
              ? 'Você ainda não criou anotações restritas para esta pessoa.'
              : 'Nenhuma evolução foi salva para este paciente.'
          }
          action={
            <Button
              disabled={!canWrite}
              onClick={() => {
                setPanel('new');
              }}
            >
              {restricted ? 'Criar anotação restrita' : 'Criar evolução'}
            </Button>
          }
        />
      ) : (
        <div className={styles.timeline}>
          {!filter.invalid && filter.active && (
            <p role="status">
              {visible.length
                ? String(visible.length) + ' resultado(s) em todo o histórico selecionado'
                : 'Nenhum registro encontrado.'}
            </p>
          )}
          {visible.map((record) => (
            <article key={record.id} className={styles.record}>
              <div className={styles.meta}>
                <div>
                  <time dateTime={record.createdAt}>
                    {new Date(record.createdAt).toLocaleString('pt-BR')}
                  </time>
                  <p>por {record.authorName}</p>
                </div>
                {record.amendmentOf && <Badge tone="warning">Adendo</Badge>}
              </div>
              <p className={styles.body}>{record.body}</p>
              {record.amendmentOf && <AmendmentContext record={record} records={byId} />}
              <footer>
                <span>Integridade: {record.contentHash.slice(0, 12)}…</span>
                <Button
                  disabled={!canWrite}
                  variant="ghost"
                  onClick={() => {
                    setSelected(record.id);
                    setPanel('amend');
                  }}
                >
                  Adicionar adendo
                </Button>
              </footer>
            </article>
          ))}
        </div>
      )}
      <RightPanel
        open={panel === 'new'}
        title={restricted ? 'Nova anotação restrita' : 'Nova evolução'}
        description="O salvamento cria um registro permanente e auditável."
        width="lg"
        onClose={() => {
          setPanel(null);
        }}
      >
        <ClinicalRecordForm
          restricted={restricted}
          submitLabel={restricted ? 'Salvar anotação restrita' : 'Salvar registro'}
          key={patientId}
          onSubmit={async (body) => {
            await create({ patientId, body });
            setPanel(null);
          }}
        />
      </RightPanel>
      <RightPanel
        open={panel === 'amend'}
        title={restricted ? 'Adendo restrito' : 'Adicionar adendo'}
        description="O registro original será preservado integralmente."
        width="lg"
        onClose={() => {
          setPanel(null);
        }}
      >
        <ClinicalRecordForm
          restricted={restricted}
          amendment
          submitLabel="Salvar adendo"
          onSubmit={async (body) => {
            if (!selected) return;
            await amend(selected, body);
            setPanel(null);
          }}
        />
      </RightPanel>
    </section>
  );
}
