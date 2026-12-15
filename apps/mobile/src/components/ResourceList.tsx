import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { colors, spacing } from '../theme/tokens';
import { StateView } from './StateView';
export function ResourceList<T>({
  data,
  loading,
  refreshing,
  error,
  onRefresh,
  keyFor,
  renderItem,
  emptyTitle,
}: {
  data: readonly T[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  onRefresh: () => void;
  keyFor: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  emptyTitle: string;
}) {
  const refreshControl = (
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} />
  );
  if (data.length === 0) {
    const state = loading ? (
      <StateView state="loading" title="Carregando…" />
    ) : error ? (
      <StateView
        state="error"
        title="Não foi possível carregar"
        description={error}
        onRetry={onRefresh}
      />
    ) : (
      <StateView
        state="empty"
        title={emptyTitle}
        description="Puxe para atualizar a lista neste dispositivo."
      />
    );
    return (
      <ScrollView refreshControl={refreshControl} contentContainerStyle={styles.empty}>
        {state}
      </ScrollView>
    );
  }
  return (
    <ScrollView refreshControl={refreshControl} contentContainerStyle={styles.list}>
      {error ? (
        <StateView
          state="error"
          title="A lista pode estar desatualizada"
          description={error}
          onRetry={onRefresh}
        />
      ) : null}
      {data.map((item) => (
        <View key={keyFor(item)}>{renderItem(item)}</View>
      ))}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  empty: { flexGrow: 1 },
  list: { gap: spacing.md, paddingBottom: spacing.xxl },
});
