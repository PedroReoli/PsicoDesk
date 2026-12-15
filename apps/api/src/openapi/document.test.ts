import {
  acknowledgeBatchSchema,
  createBatchSchema,
  deviceTokenInputSchema,
  registerDeviceInputSchema,
  syncPushSchema,
} from '@healthly/sync-protocol';
import { uploadInputSchema } from '../routes/uploads.js';
import { it, expect } from 'vitest';
import { generateDocument } from './generate.js';
import { clinicalDocs } from './clinical.js';

it('confere o JSON do Swagger com cada operação, permissões, contratos e exemplos', async () => {
  const doc = await generateDocument();
  const operations = new Set<string>();
  const keys: string[] = [];
  expect(doc.openapi).toBe('3.0.3');
  for (const path of Object.keys(doc.paths)) {
    expect(path).not.toMatch(/\.(css|js)$/);
    for (const [verb, op] of Object.entries<any>(doc.paths[path])) {
      expect(op.operationId).toBeTruthy();
      expect(operations.has(op.operationId)).toBe(false);
      operations.add(op.operationId);
      expect(op.summary).toBeTruthy();
      expect(op.description).toBeTruthy();
      expect(op.tags.length).toBeGreaterThan(0);
      for (const [, name] of path.matchAll(/\{(\w+)\}/g))
        expect(op.parameters).toContainEqual(
          expect.objectContaining({ name, in: 'path', required: true }),
        );
      if (!path.startsWith('/clinic/api/')) continue;
      const key = verb.toUpperCase() + ' ' + path.slice('/clinic/api'.length);
      keys.push(key);
      const spec = clinicalDocs[key]!;
      expect(op.responses['401'].content['application/json'].schema.required).toContain(
        'requestId',
      );
      if (verb !== 'get')
        expect(op.parameters).toContainEqual(
          expect.objectContaining({ name: 'X-Healthly-Clinic', required: true }),
        );
      if (spec.body) {
        const json = op.requestBody.content['application/json'];
        expect(json.schema).toBeDefined();
        expect(json.example, key).toBeDefined();
        expect(spec.body.safeParse(json.example).success, key).toBe(true);
      }
      if (spec.response)
        expect(op.responses['200'].content['application/json'].schema).toBeDefined();
      else expect(op.responses['204']).toBeDefined();
    }
  }
  expect(keys.sort()).toEqual(Object.keys(clinicalDocs).sort());
  expect(doc.paths['/clinic/api/login'].post.security).toEqual([]);
  expect(doc.paths['/clinic/api/import'].post.security).toEqual([{ importCode: [] }]);
  expect(doc.paths['/clinic/api/research'].post.security).toEqual([{ clinicSession: [] }]);
  expect(
    doc.paths['/v1/audit/events'].get.parameters.map((p: { name: string }) => p.name),
  ).toContain('limit');
  expect(
    doc.paths['/v1/uploads/presign'].post.requestBody.content['application/json'].schema.properties
      .sizeBytes.maximum,
  ).toBe(20971520);
  expect(JSON.stringify(doc)).not.toContain('deterministic-device-secret');
});

it('valida exemplos dos dispositivos nos contratos do protocolo', async () => {
  const doc = await generateDocument();
  const contracts = {
    '/v1/devices/register': registerDeviceInputSchema,
    '/v1/auth/token': deviceTokenInputSchema,
    '/v1/batches': createBatchSchema,
    '/v1/batches/{id}/ack': acknowledgeBatchSchema,
    '/v1/sync/push': syncPushSchema,
    '/v1/uploads/presign': uploadInputSchema,
  };
  const inputs = Object.keys(doc.paths).filter(
    (path) => path.startsWith('/v1/') && doc.paths[path].post?.requestBody,
  );
  expect(inputs.sort()).toEqual(Object.keys(contracts).sort());
  for (const [path, contract] of Object.entries(contracts)) {
    const { example } = doc.paths[path].post.requestBody.content['application/json'];
    expect(contract.safeParse(example).success, path).toBe(true);
  }
});
