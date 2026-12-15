import { Redirect, router } from 'expo-router';
import {
  validateClinic,
  validateDesktop,
  validateProvisioning,
} from '../src/auth/provisioningValidation';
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
  const [step, setStep] = useState(1);
  const [problem, setProblem] = useState('');
  if (session) return <Redirect href="/(tabs)/dashboard" />;
  const advance = async () => {
    if (loading || cleanupPending) return;
    const input = {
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
    };
    setProblem('');
    try {
      if (step === 1) validateClinic(input);
      else if (step === 2) validateDesktop(input);
      else validateProvisioning(input);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'Confira os dados desta etapa.');
      return;
    }
    if (step < 3) {
      setStep(step + 1);
      return;
    }
    try {
      await provision(input);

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
        <ScrollView
          key={step}
          contentContainerStyle={styles.page}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brand}>
            <Text accessibilityLiveRegion="polite" style={styles.progress}>
              ETAPA {step} DE 3
            </Text>
            <View style={styles.track}>
              {[1, 2, 3].map((value) => (
                <View key={value} style={[styles.segment, value <= step && styles.done]} />
              ))}
            </View>
            <Text accessibilityRole="header" style={styles.name}>
              Conectar ao Healthly
            </Text>
            <Text style={styles.tagline}>
              {step === 1
                ? 'Tenha em mãos os dados fornecidos pela clínica. Identifique este celular para reconhecê-lo depois.'
                : step === 2
                  ? 'Compare a impressão digital com a que aparece no computador antes de avançar.'
                  : 'Informe a chave recebida da clínica. Ela fica neste dispositivo.'}
            </Text>
          </View>
          <View style={styles.form}>
            {step === 1 && (
              <>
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
                <Field
                  label="Nome deste dispositivo"
                  value={deviceName}
                  onChangeText={setDeviceName}
                />
                <Text style={styles.label}>Perfil informado pela clínica</Text>
                <Text style={styles.label}>
                  Esta escolha filtra as telas locais. A equipe define os dados enviados no
                  computador.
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
              </>
            )}
            {step === 2 && (
              <>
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
              </>
            )}
            {step === 3 && (
              <>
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
              </>
            )}
            {problem || (error && (step === 3 || cleanupPending)) ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {problem || error}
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
              label={
                step === 1
                  ? 'Continuar para o computador'
                  : step === 2
                    ? 'Continuar para a chave'
                    : 'Conectar dispositivo'
              }
              loading={loading}
              disabled={cleanupPending}
              onPress={() => {
                void advance();
              }}
            />
            {step > 1 && (
              <AppButton
                label="Voltar"
                tone="secondary"
                disabled={loading}
                onPress={() => {
                  setProblem('');
                  setStep(step - 1);
                }}
              />
            )}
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
  progress: {
    color: colors.mint,
    fontSize: typography.caption,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  track: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm },
  segment: { height: 4, flex: 1, borderRadius: radius.pill, backgroundColor: '#54658B' },
  done: { backgroundColor: colors.mint },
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
