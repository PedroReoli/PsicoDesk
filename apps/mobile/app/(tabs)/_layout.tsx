import { Redirect, Tabs } from 'expo-router';
import { Text, type ColorValue } from 'react-native';
import { canAccess } from '../../src/security/permissions';
import { useAuth } from '../../src/auth/AuthProvider';
import { colors } from '../../src/theme/tokens';
const icon =
  (symbol: string) =>
  ({ color }: { color: ColorValue }) => (
    <Text accessible={false} style={{ color, fontSize: 18 }}>
      {symbol}
    </Text>
  );
export default function TabsLayout() {
  const { session } = useAuth();
  if (!session) return <Redirect href="/login" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.muted,
        tabBarActiveBackgroundColor: colors.brandSoft,
        tabBarLabelStyle: { fontWeight: '600' },
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
      }}
    >
      <Tabs.Screen name="dashboard" options={{ title: 'Início', tabBarIcon: icon('↻') }} />
      <Tabs.Screen
        name="agenda"
        options={{
          href: canAccess(session.role, 'appointment') ? '/agenda' : null,
          title: 'Agenda',
          tabBarIcon: icon('□'),
        }}
      />
      <Tabs.Screen
        name="pacientes"
        options={{
          href: canAccess(session.role, 'patient') ? '/pacientes' : null,
          title: 'Pacientes',
          tabBarIcon: icon('♙'),
        }}
      />
      <Tabs.Screen name="mais" options={{ title: 'Mais', tabBarIcon: icon('•••') }} />
      <Tabs.Screen name="prontuario" options={{ href: null }} />
      <Tabs.Screen name="financeiro" options={{ href: null }} />
      <Tabs.Screen name="documentos" options={{ href: null }} />
      <Tabs.Screen name="configuracoes" options={{ href: null }} />
    </Tabs>
  );
}
