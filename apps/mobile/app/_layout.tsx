import { MotionProvider } from '../src/theme/Motion';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PrivacyProvider } from '../src/privacy/PrivacyProvider';
import { AuthProvider } from '../src/auth/AuthProvider';
import { SyncProvider } from '../src/sync/SyncProvider';
import { colors } from '../src/theme/tokens';
export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <MotionProvider>
        <AuthProvider>
          <PrivacyProvider>
            <SyncProvider>
              <StatusBar style="dark" />
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.background },
                }}
              />
            </SyncProvider>
          </PrivacyProvider>
        </AuthProvider>
      </MotionProvider>
    </SafeAreaProvider>
  );
}
