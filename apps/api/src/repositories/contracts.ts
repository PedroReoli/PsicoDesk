import type { RegisterDeviceInput } from '@psicodesk/sync-protocol';
import type {
  AcknowledgeBatch,
  BatchListQuery,
  CreateBatch,
  DevicePeer,
  SyncPush,
} from '@psicodesk/sync-protocol';
import type {
  BatchListOutcome,
  DeviceIdentity,
  PullOutcome,
  PushOutcome,
  Scope,
  StoredBatch,
} from '../domain/types.js';

export interface HealthRepository {
  ping(): Promise<boolean>;
}

export interface AuthRepository {
  findDevice(clinicId: string, deviceId: string): Promise<DeviceIdentity | null>;
  touchDevice(clinicId: string, deviceId: string): Promise<void>;
}

export interface DeviceRegistrationRepository {
  consumeEnrollmentAndCreateDevice(input: {
    clinicId: string;
    enrollmentTokenHash: string;
    deviceId: string;
    deviceName: RegisterDeviceInput['deviceName'];
    deviceSecretHash: string;
    signingPublicKey: string;
    signingKeyFingerprint: string;
    createdAt: string;
    requestId?: string | undefined;
  }): Promise<{ scopes: string[] } | null>;
}

export interface DeviceDirectoryRepository {
  listPeers(clinicId: string, deviceId: string): Promise<DevicePeer[]>;
}

export interface BatchRepository {
  isActiveTarget(clinicId: string, deviceId: string): Promise<boolean>;
  create(
    clinicId: string,
    idempotencyKey: string,
    input: CreateBatch,
    payload: Uint8Array,
    requestId?: string,
  ): Promise<{ batch: StoredBatch; created: boolean }>;
  findMetadata(clinicId: string, deviceId: string, batchId: string): Promise<StoredBatch | null>;
  listForTarget(
    clinicId: string,
    deviceId: string,
    query: BatchListQuery,
  ): Promise<BatchListOutcome>;
  findPayload(
    clinicId: string,
    deviceId: string,
    batchId: string,
    requestId?: string,
  ): Promise<StoredBatch | null>;
  acknowledge(
    clinicId: string,
    deviceId: string,
    batchId: string,
    input: AcknowledgeBatch,
    requestId?: string,
  ): Promise<StoredBatch | null>;
  softDelete(
    clinicId: string,
    deviceId: string,
    batchId: string,
    requestId?: string,
  ): Promise<boolean>;
}

export interface SyncRepository {
  push(
    clinicId: string,
    deviceId: string,
    input: SyncPush,
    requestId?: string,
  ): Promise<PushOutcome>;
  pull(clinicId: string, deviceId: string, cursor: string, limit: number): Promise<PullOutcome>;
}
