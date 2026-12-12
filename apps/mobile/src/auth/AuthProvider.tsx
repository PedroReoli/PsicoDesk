import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { ApiError } from '../api/client';
import { clearProtectedCache } from '../database/cacheRepository';
import { cancelSyncReminder } from '../privacy/syncReminder';
import { deleteDataKey } from '../security/dataCipher';
import type { DeviceCredentials, DeviceSession } from '../types/sync';
import { issueDeviceToken, registerDevice } from './authService';
import type { ProvisioningInput } from './provisioningValidation';
import {
  deleteDevice,
  markCleanupPending,
  readDevice,
  saveDevice,
  wasCleanupInterrupted,
} from './sessionStorage';
import { purgeDevice } from './deviceCleanup';
import { DeviceChangedError, DeviceLifecycle, type DeviceCommit } from './deviceLifecycle';

interface AuthValue {
  session: DeviceSession | null;
  loading: boolean;
  error: string | null;
  provision: (input: ProvisioningInput) => Promise<void>;
  getAccessToken: (refresh?: boolean) => Promise<string>;
  withDevice: <T>(
    expected: DeviceCredentials,
    work: (commit: DeviceCommit) => Promise<T>,
  ) => Promise<T>;
  credentials: DeviceCredentials | null;
  logout: () => Promise<void>;
  cleanupPending: boolean;
}
const AuthContext = createContext<AuthValue | null>(null);
function toSession(
  credentials: DeviceCredentials,
  accessToken: string | null,
  expiresAt: string | null,
): DeviceSession {
  return {
    serverUrl: credentials.serverUrl,
    clinicId: credentials.clinicId,
    deviceId: credentials.deviceId,
    deviceName: credentials.deviceName,
    role: credentials.role,
    accessToken,
    expiresAt,
  };
}
async function purgeLocalDevice() {
  await cancelSyncReminder().catch(() => undefined);
  const complete = await purgeDevice({
    markPending: markCleanupPending,
    deleteCredentials: deleteDevice,
    clearDatabase: clearProtectedCache,
    deleteLocalKey: deleteDataKey,
  });
  if (!complete) throw new Error('Não foi possível limpar todos os dados locais. Tente novamente.');
}
export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<DeviceSession | null>(null);
  const [credentials, setCredentials] = useState<DeviceCredentials | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cleanupPending, setCleanupPending] = useState(false);
  const [lifecycle] = useState(() => new DeviceLifecycle());
  const refresh = useRef<{ generation: number; token: Promise<string> } | null>(null);
  const credentialsRef = useRef<DeviceCredentials | null>(null);
  const sessionRef = useRef<DeviceSession | null>(null);
  const apply = useCallback(
    (nextCredentials: DeviceCredentials | null, nextSession: DeviceSession | null) => {
      credentialsRef.current = nextCredentials;
      sessionRef.current = nextSession;
      setCredentials(nextCredentials);
      setSession(nextSession);
    },
    [],
  );
  const clearDevice = useCallback(async () => {
    const generation = lifecycle.advance();
    apply(null, null);
    setError(null);
    setCleanupPending(true);
    try {
      await lifecycle.commit(generation)(purgeLocalDevice);
      if (lifecycle.current === generation) setCleanupPending(false);
    } catch (cause) {
      if (lifecycle.current === generation)
        setError('Não foi possível concluir a limpeza local. Tente desprovisionar novamente.');
      throw cause;
    } finally {
      if (lifecycle.current === generation) setLoading(false);
    }
  }, [apply, lifecycle]);

  const refreshToken = useCallback(
    (current: DeviceCredentials) => {
      const generation = lifecycle.current;
      if (refresh.current?.generation === generation) return refresh.current.token;
      const token = (async () => {
        try {
          const issued = await issueDeviceToken(current);
          await lifecycle.commit(generation)(async () => {
            await saveDevice({ credentials: current, ...issued });
            if (lifecycle.current === generation)
              apply(current, toSession(current, issued.accessToken, issued.expiresAt));
          });
          return issued.accessToken;
        } catch (cause) {
          if (
            lifecycle.current === generation &&
            cause instanceof ApiError &&
            cause.code === 'AUTH_REQUIRED'
          ) {
            await clearDevice();
            setError('O dispositivo não está mais autorizado. Provisione novamente.');
          }
          throw cause;
        } finally {
          if (refresh.current?.generation === generation) refresh.current = null;
        }
      })();
      refresh.current = { generation, token };
      return token;
    },
    [apply, clearDevice, lifecycle],
  );

  const withDevice = useCallback(
    async <T,>(expected: DeviceCredentials, work: (commit: DeviceCommit) => Promise<T>) => {
      if (credentialsRef.current !== expected) throw new DeviceChangedError();
      const generation = lifecycle.current;
      try {
        return await work(lifecycle.commit(generation));
      } finally {
        if (lifecycle.current !== generation) throw new DeviceChangedError();
      }
    },
    [lifecycle],
  );
  useEffect(() => {
    const generation = lifecycle.current;
    void (async () => {
      try {
        if (await wasCleanupInterrupted()) {
          if (lifecycle.current === generation) await clearDevice();
          return;
        }
        const stored = await readDevice();
        if (!stored || lifecycle.current !== generation) return;
        const offlineSession = toSession(stored.credentials, stored.accessToken, stored.expiresAt);
        apply(stored.credentials, offlineSession);
        const validUntil = stored.expiresAt ? Date.parse(stored.expiresAt) : 0;
        if (!stored.accessToken || validUntil <= Date.now() + 60_000)
          await refreshToken(stored.credentials);
      } catch (cause) {
        if (lifecycle.current === generation && !(cause instanceof ApiError))
          setError('Não foi possível recuperar o pareamento local.');
      } finally {
        if (lifecycle.current === generation) setLoading(false);
      }
    })();
  }, [apply, clearDevice, lifecycle, refreshToken]);
  const provision = useCallback(
    async (input: ProvisioningInput) => {
      const generation = lifecycle.advance();
      setLoading(true);
      setError(null);
      try {
        await lifecycle.commit(generation)(async () => {
          setCleanupPending(true);
          await purgeLocalDevice();
          if (lifecycle.current === generation) setCleanupPending(false);
        });
        const nextCredentials = await registerDevice(input);
        const token = await issueDeviceToken(nextCredentials);
        await lifecycle.commit(generation)(async () => {
          await saveDevice({ credentials: nextCredentials, ...token });
          if (lifecycle.current === generation)
            apply(nextCredentials, toSession(nextCredentials, token.accessToken, token.expiresAt));
        });
      } catch (cause) {
        if (lifecycle.current === generation)
          setError(
            cause instanceof Error ? cause.message : 'Não foi possível provisionar o dispositivo.',
          );
        throw cause;
      } finally {
        if (lifecycle.current === generation) setLoading(false);
      }
    },
    [apply, lifecycle],
  );
  const getAccessToken = useCallback(
    async (refresh = false) => {
      const currentCredentials = credentialsRef.current;
      const currentSession = sessionRef.current;
      if (!currentCredentials || !currentSession)
        throw new ApiError('Dispositivo não provisionado.', 401, 'AUTH_REQUIRED');
      if (
        !refresh &&
        currentSession.accessToken &&
        currentSession.expiresAt &&
        Date.parse(currentSession.expiresAt) > Date.now() + 60_000
      )
        return currentSession.accessToken;
      return refreshToken(currentCredentials);
    },
    [refreshToken],
  );
  const value = useMemo(
    () => ({
      session,
      loading,
      error,
      provision,
      getAccessToken,
      credentials,
      withDevice,
      logout: clearDevice,
      cleanupPending,
    }),
    [
      session,
      loading,
      error,
      provision,
      getAccessToken,
      credentials,
      withDevice,
      clearDevice,
      cleanupPending,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth deve ser usado dentro de AuthProvider.');
  return value;
}
