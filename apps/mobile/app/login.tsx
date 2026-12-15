import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../src/auth/AuthProvider';
import { AppButton } from '../src/components/AppButton';
import { colors, radius, spacing, typography } from '../src/theme/tokens';
import type { MobileRole } from '../src/types/sync';

const roles: ReadonlyArray<[MobileRole, string]> = [
  ['owner', 'Titular'],
  ['admin', 'Administração'],
  ['psychologist', 'Equipe clínica'],
  ['receptionist', 'Recepção'],
  ['finance', 'Financeiro'],
];
const initialServer = process.env.EXPO_PUBLIC_API_URL ?? '';
export default function ProvisioningScreen() {
  const { session, loading, error, provision, cleanupPending, logout } = useAuth();
  const [serverUrl, setServerUrl] = useState(initialServer);
  const [clinicId, setClinicId] = useState('');
  const [enrollmentToken, setEnrollmentToken] = useState('');
  const [deviceName, setDeviceName] = useState('Meu celular');
  const [role, setRole] = useState<MobileRole>('psychologist');
  const [syncKeyHex, setSyncKeyHex] = useState('');
  const [syncKeyId, setSyncKeyId] = useState('clinic-v1');
  const [peerDeviceId, setPeerDeviceId] = useState('');
  const [trustedPeerPublicKey, setTrustedPeerPublicKey] = useState('');
  const [trustedPeerFingerprint, setTrustedPeerFingerprint] = useState('');
  if (session) return <Redirect href="/(tabs)/dashboard" />;
  const submit = async () => {
    try {
      await provision({
        serverUrl: serverUrl.trim(),
        clinicId: clinicId.trim(),
        enrollmentToken: enrollmentToken.trim(),
        deviceName: deviceName.trim(),
        role,
        syncKeyHex: syncKeyHex.trim(),
        syncKeyId: syncKeyId.trim(),
        peerDeviceId: peerDeviceId.trim(),
        trustedPeerPublicKey: trustedPeerPublicKey.trim(),
        trustedPeerFingerprint: trustedPeerFingerprint.trim(),
      });
      router.replace('/(tabs)/dashboard');
    } catch {
      /* Erro seguro exposto pelo provider. */
    }
  };
  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.safe}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <Text accessibilityRole="header" style={styles.name}>
              Conectar ao Healthly
            </Text>
            <Text style={styles.tagline}>
              Use os dados de pareamento entregues pela clínica. A chave clínica fica no
              dispositivo.
            </Text>
          </View>
          <View style={styles.form}>
            <Text accessibilityRole="header" style={styles.section}>
              1 · Clínica e dispositivo
            </Text>
            <Field
              label="Servidor HTTPS"
              value={serverUrl}
              onChangeText={setServerUrl}
              autoCapitalize="none"
              keyboardType="url"
            />
            <Field
              label="ID da clínica"
              value={clinicId}
              onChangeText={setClinicId}
              autoCapitalize="none"
            />
            <Field
              label="Token de provisionamento"
              value={enrollmentToken}
              onChangeText={setEnrollmentToken}
              autoCapitalize="none"
              secureTextEntry
            />
            <Field label="Nome deste dispositivo" value={deviceName} onChangeText={setDeviceName} />
            <Text style={styles.label}>Perfil informado pela clínica</Text>
            <Text style={styles.label}>
              Esta escolha filtra as telas locais. A equipe define os dados enviados no computador.
            </Text>
            <View accessibilityRole="radiogroup" style={styles.choices}>
              {roles.map(([value, label]) => (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: role === value }}
                  key={value}
                  style={[styles.choice, role === value && styles.selected]}
                  onPress={() => setRole(value)}
                >
                  <Text style={role === value ? styles.selectedText : styles.choiceText}>
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text accessibilityRole="header" style={styles.section}>
              2 · Computador pareado
            </Text>
            <Field
              label="ID do desktop pareado"
              value={peerDeviceId}
              onChangeText={setPeerDeviceId}
              autoCapitalize="none"
            />
            <Field
              label="Chave pública do desktop"
              value={trustedPeerPublicKey}
              onChangeText={setTrustedPeerPublicKey}
              autoCapitalize="none"
              secureTextEntry
            />
            <Field
              label="Impressão digital da chave do computador"
              value={trustedPeerFingerprint}
              onChangeText={setTrustedPeerFingerprint}
              autoCapitalize="none"
            />
            <Text accessibilityRole="header" style={styles.section}>
              3 · Chave da clínica
            </Text>
            <Field
              label="ID da chave clínica"
              value={syncKeyId}
              onChangeText={setSyncKeyId}
              autoCapitalize="none"
            />
            <Field
              label="Chave clínica (64 caracteres hex)"
              value={syncKeyHex}
              onChangeText={setSyncKeyHex}
              autoCapitalize="none"
              secureTextEntry
            />
            {error ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            ) : null}
            {cleanupPending && (
              <AppButton
                label="Concluir exclusão dos dados locais"
                tone="secondary"
                onPress={() => void logout().catch(() => undefined)}
              />
            )}
            <AppButton
              label="Conectar dispositivo"
              loading={loading}
              disabled={
                cleanupPending ||
                !serverUrl ||
                !clinicId ||
                !enrollmentToken ||
                !syncKeyHex ||
                !peerDeviceId ||
                !trustedPeerPublicKey ||
                !trustedPeerFingerprint
              }
              onPress={() => {
                void submit();
              }}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
function Field({ label, ...props }: { label: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCorrect={false}
        placeholderTextColor={colors.muted}
        style={styles.input}
        {...props}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  page: { flexGrow: 1, justifyContent: 'center', padding: spacing.xl, gap: spacing.xl },
  brand: {
    gap: spacing.sm,
    padding: spacing.xl,
    backgroundColor: colors.ink,
    borderRadius: radius.lg,
  },
  section: { fontSize: 19, fontWeight: '700', color: colors.ink, marginTop: spacing.sm },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  choice: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  selected: { backgroundColor: colors.brand, borderColor: colors.brand },
  selectedText: { color: colors.surface, fontWeight: '700' },
  choiceText: { color: colors.text },
  name: { color: colors.surface, fontSize: 30, fontWeight: '800' },
  tagline: { color: colors.mint, fontSize: typography.body, lineHeight: 23 },
  form: { gap: spacing.md },
  field: { gap: spacing.xs },
  label: { color: colors.text, fontWeight: '700' },
  input: {
    minHeight: 52,
    paddingHorizontal: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: typography.body,
  },
  error: {
    color: colors.danger,
    backgroundColor: colors.dangerSoft,
    padding: spacing.md,
    borderRadius: radius.md,
  },
});
