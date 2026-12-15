import { useAuth } from '../auth/AuthProvider';
import { canAccess, resourceForEntity } from '../security/permissions';
import { useCallback, useEffect, useState } from 'react';
import {
  projectionCounts,
  listProjection,
  type ProjectionRecord,
} from '../database/projectionRepository';
import { useSync } from '../sync/SyncProvider';
import type { ProjectionEntity } from '../types/sync';
export function useProjection(entity: ProjectionEntity) {
  const { credentials } = useAuth();
  const { projectionVersion, syncNow, syncing } = useSync();
  const role = credentials?.role;
  const allowed = role && canAccess(role, resourceForEntity(entity));
  const key = allowed ? [credentials?.deviceId, role, entity].join('/') : null;
  const [result, setResult] = useState<{
    key: string;
    data: ProjectionRecord[];
    error: string | null;
  } | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!allowed || !role || !key) {
      setResult(null);
      return;
    }
    let current = true;
    void listProjection(entity, role)
      .then((data) => {
        if (current) setResult({ key, data, error: null });
      })
      .catch(() => {
        if (current)
          setResult((old) => ({
            key,
            data: old?.key === key ? old.data : [],
            error: 'Não foi possível abrir os dados deste dispositivo.',
          }));
      });
    return () => {
      current = false;
    };
  }, [allowed, key, role, entity, projectionVersion, reload]);
  const refresh = useCallback(async () => {
    if (!allowed) return;
    await syncNow();
    setReload((value) => value + 1);
  }, [allowed, syncNow]);
  const shown = result?.key === key ? result : null;
  return {
    data: shown?.data ?? [],
    loading: !!key && !shown,
    error: shown?.error ?? null,
    refresh,
    refreshing: syncing,
  };
}

export function useOverview() {
  const { session } = useAuth();
  const { projectionVersion } = useSync();
  const role = session?.role;
  const device = session?.deviceId;
  const [result, setResult] = useState<{
    device: string;
    role: string;
    counts: Awaited<ReturnType<typeof projectionCounts>> | null;
  } | null>(null);
  useEffect(() => {
    let current = true;
    if (role && device)
      void projectionCounts(role)
        .then((counts) => {
          if (current) setResult({ device, role, counts });
        })
        .catch(() => {
          if (current) setResult({ device, role, counts: null });
        });
    return () => {
      current = false;
    };
  }, [role, device, projectionVersion]);
  return result && result.device === device && result.role === role ? result.counts : undefined;
}
