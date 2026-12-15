import { useAuth } from '../../src/auth/AuthProvider';
import { canAccess } from '../../src/security/permissions';
import { router } from 'expo-router';
import { View } from 'react-native';
import { AppButton } from '../../src/components/AppButton';
import { Screen } from '../../src/components/Screen';
import { SyncBadge } from '../../src/components/SyncBadge';
import { spacing } from '../../src/theme/tokens';
const links = [
  { resource: 'clinicalRecord', label: 'Prontuário', route: '/(tabs)/prontuario' },
  { resource: 'finance', label: 'Financeiro', route: '/(tabs)/financeiro' },
  { resource: 'document', label: 'Documentos', route: '/(tabs)/documentos' },
  { resource: 'settings', label: 'Configurações', route: '/(tabs)/configuracoes' },
] as const;
export default function MoreScreen() {
  const { session } = useAuth();
  return (
    <Screen
      title="Mais"
      description="Áreas disponíveis para o perfil deste dispositivo."
      action={<SyncBadge />}
    >
      <View style={{ gap: spacing.md }}>
        {links
          .filter((item) => session && canAccess(session.role, item.resource))
          .map((item) => (
            <AppButton
              key={item.route}
              label={item.label}
              tone="secondary"
              onPress={() => router.push(item.route as never)}
            />
          ))}
      </View>
    </Screen>
  );
}
