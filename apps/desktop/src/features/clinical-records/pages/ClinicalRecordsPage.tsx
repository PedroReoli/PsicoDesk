import { useAuthSession } from '../../auth/hooks/useAuthSession';
import { DentalHistory } from '../components/DentalHistory';
import { ClinicalSummary } from '../components/ClinicalSummary';
import { Groups } from '../components/Groups';
import { Consents } from '../components/Consents';
import { Observations } from '../components/Observations';
import { FollowUps } from '../components/FollowUps';
import { useCallback, useState } from 'react';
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
  const [panel, setPanel] = useState<'new' | 'amend' | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const { records, loading, error, reload, create, amend } = useClinicalRecords(
    patientId,
    restricted,
  );
  const normalize = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const visible = records.filter(
    (record) =>
      record.patientId === patientId &&
      normalize(
        [
          record.authorName,
          record.body,
          new Date(record.createdAt).toLocaleDateString('pt-BR'),
        ].join(' '),
      ).includes(normalize(query.trim())),
  );
  return (
    <section className={styles.page}>
      <PageHeader
        eyebrow="Acesso restrito"
        title={restricted ? 'Minhas anotações restritas' : 'Prontuário'}
        description={
          restricted
            ? 'Somente sua conta com vínculo ativo pode consultar estas anotações no aplicativo. Elas ficam nos backups locais e não são transferidas ao portal ou celular. Registre também no prontuário o necessário para o cuidado.'
            : 'A equipe vinculada com permissão de leitura pode consultar estas evoluções.'
        }
        actions={
          <Button
            disabled={!patientId || !canWrite}
            onClick={() => {
              setPanel('new');
            }}
          >
            {restricted ? 'Nova anotação restrita' : 'Nova evolução'}
          </Button>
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
            setQuery('');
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
      {!restricted && (
        <div>
          <Button
            variant="ghost"
            onClick={() => {
              openFollow('team');
            }}
          >
            Pendências da equipe
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              openFollow('groups');
            }}
          >
            Atendimentos em grupo
          </Button>
          {patientId && (
            <Button
              variant="ghost"
              onClick={() => {
                openFollow('consents');
              }}
            >
              Consentimentos
            </Button>
          )}
          {patientId && (
            <Button
              variant="ghost"
              onClick={() => {
                openFollow('observations');
              }}
            >
              Medidas de acompanhamento
            </Button>
          )}
          {patientId && (
            <Button
              variant="ghost"
              onClick={() => {
                openFollow('patient');
              }}
            >
              Acompanhamento deste paciente
            </Button>
          )}
        </div>
      )}
      {patientId && (
        <div>
          {!restricted && (
            <Button variant="ghost" onClick={openReports}>
              Meus relatórios clínicos
            </Button>
          )}
          <Button variant="ghost" onClick={switchView}>
            {restricted ? 'Voltar ao prontuário compartilhado' : 'Minhas anotações restritas'}
          </Button>
        </div>
      )}
      {patientId && (
        <label className={styles.label}>
          Pesquisar por profissional, data, instrumento ou texto
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
        </label>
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
          {!visible.length && <p role="status">Nenhum registro encontrado.</p>}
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
