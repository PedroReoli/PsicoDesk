export interface DeviceCleanupDependencies {
  markPending: (pending: boolean) => Promise<void>;
  deleteCredentials: () => Promise<void>;
  clearDatabase: () => Promise<void>;
  deleteLocalKey: () => Promise<void>;
}
export async function purgeDevice(dependencies: DeviceCleanupDependencies) {
  const markerSaved = await dependencies.markPending(true).then(
    () => true,
    () => false,
  );
  const results = await Promise.allSettled([
    dependencies.deleteCredentials(),
    dependencies.clearDatabase(),
  ]);
  const [key] = await Promise.allSettled([dependencies.deleteLocalKey()]);
  if ([key, ...results].some((result) => result.status === 'rejected')) {
    if (!markerSaved) await dependencies.markPending(true);
    return false;
  }
  await dependencies.markPending(false);
  return true;
}
