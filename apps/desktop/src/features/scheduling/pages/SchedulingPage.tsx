import { useAuthSession } from '../../auth/hooks/useAuthSession';
import { useState } from 'react';
import { PageHeader } from '../../../design-system/composites/PageHeader';
import { RightPanel } from '../../../design-system/composites/RightPanel';
import { EmptyState } from '../../../design-system/composites/EmptyState';
import { Button } from '../../../design-system/primitives/Button';
import { Badge } from '../../../design-system/primitives/Badge';
import { AppointmentForm } from '../components/AppointmentForm';
import { AppointmentActions } from '../components/AppointmentActions';
import type { Appointment } from '../types/appointment.types';
import { useAppointments, weekRange } from '../hooks/useAppointments';
import styles from '../styles/scheduling.module.css';
const statusLabel = {
  scheduled: 'Agendado',
  confirmed: 'Confirmado',
  completed: 'Concluído',
  cancelled: 'Cancelado',
  no_show: 'Faltou',
} as const;
export default function SchedulingPage() {
  const { session } = useAuthSession();
  const canWrite =
    !!session && (!session.localRole || session.localRole.policy.schedule === 'write');
  const [reference, setReference] = useState(() => new Date());
  const [panel, setPanel] = useState(false);
  const [selected, setSelected] = useState<Appointment | null>(null);
  const { items, loading, error, reload, create, update } = useAppointments(reference);
  const [day, setDay] = useState<number | null>(null);
  const [filter, setFilter] = useState('');
  const range = weekRange(reference);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(range.from);
    date.setDate(date.getDate() + index);
    return date;
  });
  const week = items.filter(
    (item) =>
      Date.parse(item.startsAt) >= Date.parse(range.from) &&
      Date.parse(item.startsAt) < Date.parse(range.to),
  );
  const visible = week.filter(
    (item) =>
      (day === null || new Date(item.startsAt).getDay() === day) &&
      (!filter || item.status === filter),
  );
  function showWeek() {
    setDay(null);
    setFilter('');
  }
  function shift(days: number) {
    showWeek();
    setReference((current) => {
      const next = new Date(current);
      next.setDate(next.getDate() + days);
      return next;
    });
  }
  return (
    <section className={styles.page}>
      <PageHeader
        eyebrow="Operação"
        title="Agenda"
        description={
          canWrite
            ? 'Escolha um dia para consultar a agenda ou criar um atendimento.'
            : 'Consulte os horários da equipe. Seu acesso permite apenas leitura.'
        }
        actions={
          <Button
            disabled={!canWrite}
            onClick={() => {
              setPanel(true);
            }}
          >
            Novo agendamento
          </Button>
        }
      />
      <section className={styles.calendar} aria-label="Calendário semanal">
        <div className={styles.week}>
          <Button
            variant="ghost"
            onClick={() => {
              shift(-7);
            }}
            aria-label="Semana anterior"
          >
            ←
          </Button>
          <strong aria-live="polite">
            {days[0]?.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })} a{' '}
            {days[6]?.toLocaleDateString('pt-BR', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })}
          </strong>
          <Button
            variant="ghost"
            onClick={() => {
              shift(7);
            }}
            aria-label="Próxima semana"
          >
            →
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              const now = new Date();
              setReference(now);
              setDay(now.getDay());
              setFilter('');
            }}
          >
            Hoje
          </Button>
        </div>
        <div className={styles.days} role="group" aria-label="Filtrar por dia">
          {days.map((date, index) => {
            const count = week.filter((item) => new Date(item.startsAt).getDay() === index).length;
            return (
              <button
                key={date.toISOString()}
                type="button"
                aria-pressed={day === index}
                aria-current={
                  date.toDateString() === new Date().toDateString() ? 'date' : undefined
                }
                onClick={() => {
                  setDay(day === index ? null : index);
                }}
              >
                <span>{date.toLocaleDateString('pt-BR', { weekday: 'short' })}</span>
                <strong>{date.getDate()}</strong>
                <small>
                  {loading || error ? '—' : count === 0 ? 'Livre' : String(count) + ' na agenda'}
                </small>
              </button>
            );
          })}
        </div>
        <div className={styles.filters}>
          <label>
            Situação{' '}
            <select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
              }}
            >
              <option value="">Todas</option>
              {Object.entries(statusLabel).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <Button size="sm" variant="ghost" onClick={showWeek}>
            Ver semana inteira
          </Button>
          {!loading && !error && (
            <span role="status">
              {visible.length} de {week.length} na semana
            </span>
          )}
        </div>
      </section>
      {loading ? (
        <div className={styles.state}>Carregando agenda…</div>
      ) : error ? (
        <div className={styles.state}>
          <p role="alert">{error}</p>
          <Button onClick={() => void reload()}>Tentar novamente</Button>
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          title={
            filter
              ? 'Nenhum atendimento nesta situação'
              : day === null
                ? 'Semana livre'
                : 'Dia livre'
          }
          description={
            filter
              ? 'Altere a situação ou consulte a semana inteira.'
              : 'Não há atendimentos neste período.'
          }
          action={
            <Button
              disabled={!canWrite}
              onClick={() => {
                setPanel(true);
              }}
            >
              Agendar atendimento
            </Button>
          }
        />
      ) : (
        <div className={styles.timeline}>
          {visible.map((item) => (
            <article key={item.id} className={styles.slot}>
              <time dateTime={item.startsAt}>
                {new Date(item.startsAt).toLocaleTimeString('pt-BR', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </time>
              <div>
                <h2>{item.patientName}</h2>
                <p>{item.professionalName}</p>
                <p>
                  {new Date(item.startsAt).toLocaleDateString('pt-BR', {
                    weekday: 'long',
                    day: '2-digit',
                    month: 'short',
                  })}
                </p>
              </div>
              <Badge
                tone={
                  item.status === 'confirmed' || item.status === 'completed'
                    ? 'success'
                    : item.status === 'scheduled'
                      ? 'info'
                      : 'neutral'
                }
              >
                {statusLabel[item.status]}
              </Badge>
              {canWrite && (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={'Atualizar horário de ' + item.patientName}
                  onClick={() => {
                    setSelected(item);
                  }}
                >
                  Atualizar
                </Button>
              )}
            </article>
          ))}
        </div>
      )}
      <RightPanel
        open={panel}
        title="Novo agendamento"
        description="Selecione o paciente e o profissional. Confira o intervalo antes de salvar."
        onClose={() => {
          setPanel(false);
        }}
      >
        <AppointmentForm
          date={day === null ? undefined : days[day]}
          onSubmit={async (input) => {
            await create(input);
            const start = new Date(input.startsAt);
            setDay(start.getDay());
            setReference(start);
            setFilter('');
            setPanel(false);
          }}
        />
      </RightPanel>
      <RightPanel
        open={Boolean(selected)}
        title="Atualizar agendamento"
        description="Altere status ou remarque mantendo o controle de versão."
        onClose={() => {
          setSelected(null);
        }}
      >
        {selected && (
          <AppointmentActions
            key={`${selected.id}-${String(selected.version)}`}
            appointment={selected}
            onUpdate={async (input) => {
              await update(selected.id, input);
              if (input.startsAt) {
                const start = new Date(input.startsAt);
                setDay(start.getDay());
                setReference(start);
              }
              setFilter('');
              setSelected(null);
            }}
          />
        )}
      </RightPanel>
    </section>
  );
}
