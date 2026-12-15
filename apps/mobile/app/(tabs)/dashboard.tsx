import { StyleSheet, Text, View } from 'react-native';
import { Card } from '../../src/components/Card';
import { Screen } from '../../src/components/Screen';
import { SyncBadge } from '../../src/components/SyncBadge';
import { useAuth } from '../../src/auth/AuthProvider';
import { visibleCounters } from '../../src/security/permissions';
import { useOverview } from '../../src/data/useProjection';
import { useSync } from '../../src/sync/SyncProvider';
import { colors, spacing, typography } from '../../src/theme/tokens';
export default function DashboardScreen() {
  const { counts, error, lastSyncAt } = useSync();
  const { session } = useAuth();
  const totals = useOverview();
  const labels = { patient: 'Pacientes', appointment: 'Compromissos', charge: 'Cobranças' };
  const items = [
    ...(session ? visibleCounters(session.role) : []).map(
      (key) => [labels[key], totals ? (totals[key] ?? 0) : '—'] as const,
    ),
    ['Aguardando envio', counts.pending],
    ['Falhas de sincronização', counts.failed],
  ] as const;
  return (
    <Screen
      title="Visão geral"
      description="Dados disponíveis neste dispositivo."
      action={<SyncBadge />}
    >
      <View style={styles.grid}>
        {items.map(([label, value]) => (
          <Card key={label}>
            <Text style={styles.label}>{label}</Text>
            <Text style={styles.value}>{String(value)}</Text>
          </Card>
        ))}
      </View>
      {totals === null ? (
        <Text accessibilityRole="alert" style={styles.error}>
          Não foi possível contar os registros locais.
        </Text>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <Card>
        <Text style={styles.heading}>Sincronização</Text>
        <Text style={styles.detail}>
          O aplicativo recebe os registros enviados pelo computador pareado.
        </Text>
        <Text style={styles.detail}>
          {lastSyncAt
            ? `Última sincronização: ${new Date(lastSyncAt).toLocaleString('pt-BR')}`
            : 'Ainda não sincronizado nesta sessão.'}
        </Text>
      </Card>
    </Screen>
  );
}
const styles = StyleSheet.create({
  grid: { gap: spacing.md },
  label: { color: colors.muted },
  value: { color: colors.text, fontSize: 28, fontWeight: '800' },
  heading: { color: colors.text, fontSize: typography.heading, fontWeight: '800' },
  detail: { color: colors.muted, lineHeight: 22 },
  error: { color: colors.danger },
});
