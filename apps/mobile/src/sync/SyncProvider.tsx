import NetInfo from '@react-native-community/netinfo';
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
import { useAuth } from '../auth/AuthProvider';
import { ApiError } from '../api/client';
import { DeviceChangedError } from '../auth/deviceLifecycle';
import { batchStore } from '../database/batchRepository';
import { createBatchEnvelope, verifyAndOpenBatch } from '../security/batchCrypto';
import type { SyncCounts } from '../types/sync';
import { ApiBatchTransport, BatchEngine } from './BatchEngine';
import { ReconnectingSocket } from './ReconnectingSocket';
interface SyncValue {
  online: boolean;
  connected: boolean;
  syncing: boolean;
  counts: SyncCounts;
  pending: number;
  failed: number;
  projectionVersion: number;
  lastSyncAt: string | null;
  error: string | null;
  syncNow: () => Promise<void>;
}
const emptyCounts: SyncCounts = { pending: 0, failed: 0, conflicts: 0, received: 0 };
const SyncContext = createContext<SyncValue | null>(null);
const engine = new BatchEngine(batchStore, new ApiBatchTransport(), {
  create: createBatchEnvelope,
  open: verifyAndOpenBatch,
});
export function SyncProvider({ children }: PropsWithChildren) {
  const { credentials, getAccessToken, withDevice } = useAuth();
  const [online, setOnline] = useState(true);
  const [connected, setConnected] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [projectionVersion, setProjectionVersion] = useState(0);
  const lock = useRef(false);
  const [counts, setCounts] = useState<SyncCounts>(emptyCounts);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const syncNow = useCallback(async () => {
    if (!credentials || !online || lock.current) return;
    lock.current = true;
    setSyncing(true);
    setError(null);
    try {
      const nextCounts = await withDevice(credentials, async (commit) => {
        try {
          return await engine.run(credentials, await getAccessToken(), commit);
        } catch (cause) {
          if (!(cause instanceof ApiError) || cause.code !== 'AUTH_REQUIRED') throw cause;
          await commit(async () => undefined);
          return engine.run(credentials, await getAccessToken(true), commit);
        }
      });
      setCounts(nextCounts);
      setProjectionVersion((value) => value + 1);
      setLastSyncAt(new Date().toISOString());
    } catch (cause) {
      if (cause instanceof DeviceChangedError) return;
      setError('Não foi possível sincronizar agora. Os envelopes locais foram preservados.');
      setCounts(await batchStore.counts());
    } finally {
      lock.current = false;
      setSyncing(false);
    }
  }, [credentials, online, getAccessToken, withDevice]);
  useEffect(() => {
    void batchStore
      .counts()
      .then(setCounts)
      .catch(() => undefined);
    return NetInfo.addEventListener((state) => {
      setOnline(Boolean(state.isConnected && state.isInternetReachable !== false));
    });
  }, []);
  useEffect(() => {
    if (online) void syncNow();
  }, [online, syncNow]);
  useEffect(() => {
    if (!credentials) return;
    const socket = new ReconnectingSocket(
      credentials,
      getAccessToken,
      (event) => {
        if ((event as { type?: unknown }).type === 'batch.available') void syncNow();
      },
      setConnected,
    );
    socket.start();
    return () => socket.stop();
  }, [credentials, getAccessToken, syncNow]);
  const value = useMemo(
    () => ({
      online,
      connected,
      syncing,
      counts,
      pending: counts.pending,
      failed: counts.failed,
      projectionVersion,
      lastSyncAt,
      error,
      syncNow,
    }),
    [online, connected, syncing, counts, projectionVersion, lastSyncAt, error, syncNow],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
export function useSync() {
  const value = useContext(SyncContext);
  if (!value) throw new Error('useSync deve ser usado dentro de SyncProvider.');
  return value;
}
