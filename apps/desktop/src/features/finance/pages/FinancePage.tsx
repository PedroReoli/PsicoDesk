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
import { formatCurrency, type Charge, type ChargeStatus } from '../types/finance.types';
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
  const summary = useMemo(
    () => charges.reduce((total, item) => total + item.amountMinor, 0),
    [charges],
  );
  return (
    <section className={styles.page}>
      <PageHeader
        eyebrow="Gestão"
        title="Financeiro"
        description="Cobranças e recebimentos sem acesso ao conteúdo clínico."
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
      <div className={styles.summary}>
        <div>
          <span>Total exibido</span>
          <strong>{formatCurrency(summary)}</strong>
        </div>
        <div>
          <span>Lançamentos</span>
          <strong>{charges.length}</strong>
        </div>
      </div>
      <div className={styles.filters}>
        {([undefined, 'pending', 'overdue', 'paid'] as const).map((value) => (
          <Button
            key={value ?? 'all'}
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
          {charges.map((charge) => (
            <article key={charge.id} className={styles.charge}>
              <div>
                <h2>{charge.patientName}</h2>
                <p>
                  {charge.description} · vence{' '}
                  {new Date(`${charge.dueDate}T12:00:00`).toLocaleDateString('pt-BR')}
                </p>
              </div>
              <strong>{formatCurrency(charge.amountMinor)}</strong>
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
        description="Valores são armazenados em centavos para preservar precisão."
        onClose={() => {
          setPanel(false);
        }}
      >
        <ChargeForm
          onSubmit={async (input) => {
            await create(input);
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
