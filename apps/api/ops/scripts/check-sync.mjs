import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
  verify,
} from 'node:crypto';
import { batchSigningPayload } from '@psicodesk/sync-protocol';
import { PostgresDatabase } from './dist/repositories/postgres/database.js';

const baseUrl = `http://127.0.0.1:${process.env.PORT ?? '8787'}`;
const clinicId = '7ea01275-97f4-4220-a5ca-482db13def06';
const originDeviceId = randomUUID();
const deviceSecret = randomBytes(32).toString('base64url');
const enrollmentToken = randomBytes(32).toString('base64url');
const senderKeys = generateKeyPairSync('ed25519');
const receiverKeys = generateKeyPairSync('ed25519');

function publicKeyBase64(key) {
  return Buffer.from(key.export({ format: 'jwk' }).x, 'base64url').toString('base64');
}

execFileSync(process.execPath, ['dist/bootstrap-clinic.js'], {
  env: {
    ...process.env,
    BOOTSTRAP_CLINIC_ID: clinicId,
    BOOTSTRAP_CLINIC_NAME: 'CI fixture',
    BOOTSTRAP_DEVICE_ID: originDeviceId,
    BOOTSTRAP_DEVICE_NAME: 'CI sender',
    BOOTSTRAP_DEVICE_SECRET: deviceSecret,
    BOOTSTRAP_ENROLLMENT_TOKEN: enrollmentToken,
    BOOTSTRAP_SIGNING_PUBLIC_KEY: publicKeyBase64(senderKeys.publicKey),
  },
});

async function request(path, { method = 'GET', body, token, headers, status = 200 } = {}) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, status, `${method} ${path}`);
  return status === 204 ? undefined : response.json();
}

const receiver = await request('/v1/devices/register', {
  method: 'POST',
  status: 201,
  body: {
    clinicId,
    deviceName: 'CI receiver',
    enrollmentToken,
    signingPublicKey: publicKeyBase64(receiverKeys.publicKey),
  },
});
async function authenticate(deviceId, secret) {
  const result = await request('/v1/auth/token', {
    method: 'POST',
    body: { clinicId, deviceId, deviceSecret: secret },
  });
  return result.accessToken;
}

const sender = await authenticate(originDeviceId, deviceSecret);
const recipient = await authenticate(receiver.deviceId, receiver.deviceSecret);
const key = randomBytes(32);
const nonce = randomBytes(12);
const plaintext = 'PsicoDesk synthetic release check';
const cipher = createCipheriv('aes-256-gcm', key, nonce);
const payload = Buffer.concat([
  cipher.update(plaintext, 'utf8'),
  cipher.final(),
  cipher.getAuthTag(),
]);
const batchId = randomUUID();
const envelope = {
  schemaVersion: 1,
  batchId,
  originDeviceId,
  targetDeviceId: receiver.deviceId,
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  contentHash: createHash('sha256').update(payload).digest('hex'),
  signerPublicKey: publicKeyBase64(senderKeys.publicKey),
  encryption: { algorithm: 'aes-256-gcm', keyId: 'ci-v1', nonce: nonce.toString('base64') },
  payloadBase64: payload.toString('base64'),
};
envelope.signature = sign(null, batchSigningPayload(envelope), senderKeys.privateKey).toString(
  'base64',
);
await request('/v1/batches', {
  method: 'POST',
  token: sender,
  status: 201,
  headers: { 'idempotency-key': batchId },
  body: envelope,
});
const { items } = await request('/v1/batches?cursor=0', { token: recipient });
assert.deepEqual(
  items.map((item) => item.batchId),
  [batchId],
);
const downloaded = await request(`/v1/batches/${batchId}/payload`, { token: recipient });
assert.ok(
  verify(
    null,
    batchSigningPayload({ ...envelope, ...downloaded }),
    senderKeys.publicKey,
    Buffer.from(envelope.signature, 'base64'),
  ),
);
const ciphertext = Buffer.from(downloaded.payloadBase64, 'base64');
const decipher = createDecipheriv('aes-256-gcm', key, nonce);
decipher.setAuthTag(ciphertext.subarray(-16));
assert.equal(
  Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]).toString(),
  plaintext,
);
await request(`/v1/batches/${batchId}/ack`, {
  method: 'POST',
  token: recipient,
  body: { status: 'applied', importedAt: new Date().toISOString() },
});

const upload = await request('/v1/uploads/presign', {
  method: 'POST',
  token: sender,
  body: {
    fileName: 'fixture.enc',
    mimeType: 'application/octet-stream',
    sizeBytes: payload.length,
    purpose: 'attachment',
  },
});
const written = await fetch(upload.url, {
  method: 'PUT',
  headers: upload.requiredHeaders,
  body: payload,
  signal: AbortSignal.timeout(10_000),
});
assert.ok(written.ok, `S3 retornou ${written.status}`);

const database = new PostgresDatabase(process.env.DATABASE_URL);
try {
  const failedBatch = { ...envelope, batchId: randomUUID() };
  failedBatch.signature = sign(
    null,
    batchSigningPayload(failedBatch),
    senderKeys.privateKey,
  ).toString('base64');
  await database.query(
    "ALTER TABLE audit_events ADD CONSTRAINT fixture_audit_failure CHECK (action <> 'batch.create') NOT VALID",
  );
  try {
    await request('/v1/batches', {
      method: 'POST',
      token: sender,
      status: 503,
      headers: { 'idempotency-key': failedBatch.batchId },
      body: failedBatch,
    });
    const rows = await database.query('SELECT 1 FROM batches WHERE clinic_id=$1 AND batch_id=$2', [
      clinicId,
      failedBatch.batchId,
    ]);
    assert.equal(rows.rowCount, 0, 'falha de auditoria precisa reverter o lote');
  } finally {
    await database.query('ALTER TABLE audit_events DROP CONSTRAINT fixture_audit_failure');
  }
} finally {
  await database.close();
}
execFileSync(process.execPath, ['dist/maintenance.js', 'revoke-device', clinicId, originDeviceId]);
await request('/v1/devices/peers', { token: sender, status: 401 });
await request('/v1/audit/events', { token: recipient, status: 403 });
const auditorId = randomUUID();
const auditorSecret = randomBytes(32).toString('base64url');
execFileSync(
  process.execPath,
  ['dist/maintenance.js', 'provision-auditor', clinicId, auditorId, 'CI auditor'],
  { env: { ...process.env, AUDITOR_DEVICE_SECRET: auditorSecret } },
);
const auditor = await authenticate(auditorId, auditorSecret);
await request('/v1/batches', { token: auditor, status: 403 });
const audit = await request('/v1/audit/events', { token: auditor });
for (const action of [
  'device.revoked',
  'device.register',
  'batch.payload_read',
  'batch.acknowledge',
  'upload.presign',
]) {
  assert.ok(
    audit.items.some((event) => event.action === action),
    action,
  );
}
const summary = await request('/v1/audit/summary', { token: auditor });
assert.ok(summary.totals.success >= 5);
assert.ok(summary.totals.denied >= 1);
console.log('Sincronização, S3, revogação e rollback por falha de auditoria validados.');
