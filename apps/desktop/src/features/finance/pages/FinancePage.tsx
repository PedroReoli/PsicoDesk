import { useAuthSession } from '../../auth/hooks/useAuthSession';
import { useMemo, useState } from 'react';
import { PageHeader } from '../../../design-system/composites/PageHeader';
import { RightPanel } from '../../../design-system/composites/RightPanel';
import { EmptyState } from '../../../design-system/composites/EmptyState';
import { Button } from '../../../design-system/primitives/Button';
import { Badge } from '../../../design-system/primitives/Badge';
import { ChargeForm } from '../components/ChargeForm';
import { PaymentForm } from '../components/PaymentForm';
import { useCharges } from '../hooks/useCharges';
import {
  formatCurrency,
  summarizeCharges,
  type Charge,
  type ChargeStatus,
} from '../types/finance.types';
import styles from '../styles/finance.module.css';
const labels = {
  pending: 'Pendente',
  overdue: 'Atrasado',
  paid: 'Recebido',
  cancelled: 'Cancelado',
} as const;
export default function FinancePage() {
  const { session } = useAuthSession();
  const canWrite =
    !!session && (!session.localRole || session.localRole.policy.finance === 'write');
  const [filter, setFilter] = useState<ChargeStatus | undefined>();
  const [panel, setPanel] = useState(false);
  const [paymentCharge, setPaymentCharge] = useState<Charge | null>(null);
  const { charges, loading, error, reload, create, registerPayment } = useCharges(filter);
  const summary = useMemo(() => summarizeCharges(charges), [charges]);
  return (
    <section className={styles.page}>
      <PageHeader
        eyebrow="Gestão"
        title="Financeiro"
        description={
          canWrite
            ? 'Crie uma cobrança e registre cada parcela quando o pagamento chegar.'
            : 'Consulte os saldos por situação. Seu cargo permite apenas leitura.'
        }
        actions={
          <Button
            disabled={!canWrite}
            onClick={() => {
              setPanel(true);
            }}
          >
            Novo lançamento
          </Button>
        }
      />
      <div className={styles.filters}>
        {([undefined, 'pending', 'overdue', 'paid', 'cancelled'] as const).map((value) => (
          <Button
            key={value ?? 'all'}
            aria-pressed={filter === value}
            variant={filter === value ? 'primary' : 'ghost'}
            onClick={() => {
              setFilter(value);
            }}
          >
            {value ? labels[value] : 'Todos'}
          </Button>
        ))}
      </div>
      {loading ? (
        <div className={styles.state}>Carregando financeiro…</div>
      ) : error ? (
        <div className={styles.state}>
          <p role="alert">{error}</p>
          <Button onClick={() => void reload()}>Tentar novamente</Button>
        </div>
      ) : charges.length === 0 ? (
        <EmptyState
          title="Nenhum lançamento"
          description="Não existem cobranças para o filtro selecionado."
          action={
            <Button
              disabled={!canWrite}
              onClick={() => {
                setPanel(true);
              }}
            >
              Criar lançamento
            </Button>
          }
        />
      ) : (
        <div className={styles.list}>
          <div className={styles.summary} aria-live="polite">
            <div>
              <span>A receber</span>
              <strong>{formatCurrency(summary.remaining)}</strong>
            </div>
            <div>
              <span>Do saldo, em atraso</span>
              <strong>{formatCurrency(summary.overdue)}</strong>
            </div>
            <div>
              <span>Já recebido</span>
              <strong>{formatCurrency(summary.received)}</strong>
            </div>
          </div>
          <p className={styles.note}>
            {charges.length} {charges.length === 1 ? 'lançamento exibido' : 'lançamentos exibidos'}{' '}
            · Totais da seleção, sem cancelados.
            {charges.length === 500 &&
              ' Limite de 500 por filtro, em ordem de vencimento decrescente.'}
          </p>
          {charges.map((charge) => (
            <article key={charge.id} className={styles.charge}>
              <div>
                <h2>{charge.patientName}</h2>
                <p>
                  {charge.description} · vence{' '}
                  {new Date(`${charge.dueDate}T12:00:00`).toLocaleDateString('pt-BR')}
                </p>
              </div>
              <div>
                <strong>{formatCurrency(charge.amountMinor)}</strong>
                {charge.paidMinor > 0 &&
                  charge.status !== 'paid' &&
                  charge.status !== 'cancelled' && (
                    <p>
                      Recebido {formatCurrency(charge.paidMinor)}
                      <br />
                      Saldo {formatCurrency(charge.amountMinor - charge.paidMinor)}
                    </p>
                  )}
              </div>
              <Badge
                tone={
                  charge.status === 'paid'
                    ? 'success'
                    : charge.status === 'overdue'
                      ? 'danger'
                      : 'neutral'
                }
              >
                {labels[charge.status]}
              </Badge>
              {charge.status !== 'paid' && charge.status !== 'cancelled' && (
                <Button
                  disabled={!canWrite}
                  variant="ghost"
                  onClick={() => {
                    setPaymentCharge(charge);
                  }}
                >
                  Registrar recebimento
                </Button>
              )}
            </article>
          ))}
        </div>
      )}
      <RightPanel
        open={panel}
        title="Nova cobrança"
        description="Escolha o paciente, informe o valor total e defina o vencimento. Evite detalhes clínicos na descrição."
        onClose={() => {
          setPanel(false);
        }}
      >
        <ChargeForm
          onSubmit={async (input) => {
            await create(input);
            setFilter(undefined);
            setPanel(false);
          }}
        />
      </RightPanel>
      <RightPanel
        open={Boolean(paymentCharge)}
        title="Registrar recebimento"
        description={
          paymentCharge
            ? `${paymentCharge.patientName} · saldo ${formatCurrency(paymentCharge.amountMinor - paymentCharge.paidMinor)}`
            : undefined
        }
        onClose={() => {
          setPaymentCharge(null);
        }}
      >
        {paymentCharge && (
          <PaymentForm
            balanceMinor={paymentCharge.amountMinor - paymentCharge.paidMinor}
            onSubmit={async (input) => {
              await registerPayment(paymentCharge.id, input);
              setPaymentCharge(null);
            }}
          />
        )}
      </RightPanel>
    </section>
  );
}
