import { UpdateNotice } from '../../settings/components/DesktopUpdates';
import { WorkGuide } from '../components/WorkGuide';
import { canViewNavigationItem } from '../../../shared/constants/navigation';
import { useAuthSession } from '../../auth/hooks/useAuthSession';
import { PageHeader } from '../../../design-system/composites/PageHeader';
import { EmptyState } from '../../../design-system/composites/EmptyState';
import { Button } from '../../../design-system/primitives/Button';
import { Badge } from '../../../design-system/primitives/Badge';
import { MetricCard } from '../components/MetricCard';
import { useDashboard } from '../hooks/useDashboard';
import styles from '../styles/dashboard.module.css';
const money = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value / 100);
export default function DashboardPage() {
  const { session } = useAuthSession();
  const role = session?.user.role;
  const schedule =
    role !== undefined && role !== 'finance' && session?.localRole?.policy.schedule !== 'none';
  const finance =
    !!session && canViewNavigationItem(session.user.role, '/financeiro', session.localRole);
  const { data, loading, error, reload } = useDashboard();
  return (
    <section className={styles.page}>
      <PageHeader
        eyebrow={new Intl.DateTimeFormat('pt-BR', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        }).format(new Date())}
        title="Visão geral"
        description={
          schedule
            ? 'Acompanhe o mês e os atendimentos de hoje.'
            : !finance
              ? 'Selecione um módulo no menu para começar.'
              : 'Acompanhe as receitas e os valores a receber.'
        }
      />
      {session?.user.role === 'owner' && <UpdateNotice sessionToken={session.token} />}
      {loading ? (
        <div role="status" className={styles.state}>
          Preparando visão da clínica…
        </div>
      ) : error ? (
        <div className={styles.state}>
          <p role="alert">{error}</p>
          <Button onClick={() => void reload()}>Tentar novamente</Button>
        </div>
      ) : (
        data && (
          <>
            {session && (
              <WorkGuide
                key={session.user.id}
                session={session}
                firstVisit={data.activePatients === 0 && data.appointmentsToday.length === 0}
              />
            )}
            <div className={styles.metrics}>
              {schedule && <MetricCard label="Sessões no mês" value={data.sessionsThisMonth} />}
              {schedule && session?.localRole?.policy.patients !== 'none' && (
                <MetricCard label="Pacientes ativos" value={data.activePatients} />
              )}
              {finance && (
                <MetricCard label="Receita no mês" value={money(data.revenueThisMonthMinor)} />
              )}
              {schedule && (
                <MetricCard label="Agenda concluída" value={`${String(data.occupancyPercent)}%`} />
              )}
            </div>
            {finance && data.pendingAmountMinor > 0 && (
              <div className={styles.warning} role="status">
                <strong>Valores pendentes</strong>
                <span>{money(data.pendingAmountMinor)} aguardam recebimento.</span>
              </div>
            )}
            {schedule && (
              <section className={styles.agenda}>
                <div className={styles.sectionTitle}>
                  <div>
                    <span>Hoje</span>
                    <h2>Atendimentos de hoje</h2>
                  </div>
                </div>
                {data.appointmentsToday.length === 0 ? (
                  <EmptyState
                    title="Agenda livre hoje"
                    description="Nenhum atendimento está programado para hoje."
                  />
                ) : (
                  <div>
                    {data.appointmentsToday.map((item) => (
                      <article className={styles.appointment} key={item.id}>
                        <time dateTime={item.startsAt}>
                          {new Date(item.startsAt).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </time>
                        <strong>{item.patientName}</strong>
                        <Badge>{item.status}</Badge>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )
      )}
    </section>
  );
}
