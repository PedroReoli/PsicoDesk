import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { AppButton } from '../components/AppButton';
import { Screen } from '../components/Screen';

const LOCK_KEY = 'psicodesk.mobile.privacy-lock.v1';
const CAPTURE_KEY = 'psicodesk.clinical-screen';
interface PrivacyActions {
  enabled: boolean;
  setProtection: (enabled: boolean) => Promise<void>;
  lock: () => void;
}
const PrivacyContext = createContext<PrivacyActions | null>(null);

async function confirmDeviceUnlock() {
  if (
    (await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE
  )
    throw new Error('Configure um bloqueio de tela no aparelho para usar esta proteção.');
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: 'Desbloquear PsicoDesk',
    cancelLabel: 'Cancelar',
    fallbackLabel: 'Usar código do aparelho',
    biometricsSecurityLevel: 'strong',
  });
  if (!result.success) throw new Error('Autenticação cancelada ou indisponível.');
}

export function PrivacyProvider({ children }: PropsWithChildren) {
  const { session } = useAuth();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [locked, setLocked] = useState(true);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const background = useRef(0);
  const authenticating = useRef(false);
  const paired = Boolean(session);

  const load = useCallback(async () => {
    setError('');
    try {
      setEnabled((await SecureStore.getItemAsync(LOCK_KEY)) === 'enabled');
    } catch {
      setError('Não foi possível carregar a proteção do aparelho.');
    }
  }, []);

  useEffect(() => {
    void load();
    const subscription = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active');
      if (state === 'background') {
        background.current++;
        setLocked(true);
      }
    });
    return () => subscription.remove();
  }, [load]);

  useEffect(() => {
    if (!paired) return;
    void ScreenCapture.preventScreenCaptureAsync(CAPTURE_KEY).catch(() => undefined);
    if (Platform.OS === 'ios')
      void ScreenCapture.enableAppSwitcherProtectionAsync(1).catch(() => undefined);
    return () => {
      void ScreenCapture.allowScreenCaptureAsync(CAPTURE_KEY).catch(() => undefined);
      if (Platform.OS === 'ios')
        void ScreenCapture.disableAppSwitcherProtectionAsync().catch(() => undefined);
    };
  }, [paired]);

  async function unlock() {
    if (authenticating.current) return;
    authenticating.current = true;
    setLoading(true);
    setError('');
    const attempt = background.current;
    try {
      await confirmDeviceUnlock();
      if (attempt === background.current) setLocked(false);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Não foi possível desbloquear o aplicativo.',
      );
    } finally {
      authenticating.current = false;
      setLoading(false);
    }
  }

  async function setProtection(active: boolean) {
    await confirmDeviceUnlock();
    if (active) {
      await SecureStore.setItemAsync(LOCK_KEY, 'enabled', {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    } else {
      await SecureStore.deleteItemAsync(LOCK_KEY);
    }
    setEnabled(active);
    setLocked(false);
  }

  const blocked = paired && (!foreground || enabled === null || (enabled && locked));
  return (
    <PrivacyContext.Provider
      value={{ enabled: enabled === true, setProtection, lock: () => setLocked(true) }}
    >
      <View
        style={[styles.content, blocked && styles.hidden]}
        importantForAccessibility={blocked ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={blocked}
      >
        {children}
      </View>
      {blocked && (
        <Screen title={enabled === null ? 'Verificando proteção' : 'PsicoDesk protegido'}>
          {error && <Text accessibilityRole="alert">{error}</Text>}
          {foreground && enabled === null && error && (
            <AppButton label="Tentar novamente" onPress={() => void load()} />
          )}
          {foreground && enabled && (
            <AppButton label="Desbloquear" loading={loading} onPress={() => void unlock()} />
          )}
        </Screen>
      )}
    </PrivacyContext.Provider>
  );
}

export function usePrivacy() {
  const context = useContext(PrivacyContext);
  if (!context) throw new Error('PrivacyProvider indisponível.');
  return context;
}

const styles = StyleSheet.create({ content: { flex: 1 }, hidden: { display: 'none' } });
