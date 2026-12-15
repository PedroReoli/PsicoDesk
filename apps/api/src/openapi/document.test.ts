import { researchInput, nextResearch, type ResearchSnapshot } from '../clinic/research.js';
import { catalog, disciplines, encounterIssue } from '../../clinic-web/care.js';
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
        if (json.examples) {
          expect(json.example).toBeUndefined();
          expect(Object.keys(json.examples).length).toBeGreaterThan(0);
          for (const sample of Object.values<{ value: unknown }>(json.examples))
            expect(spec.body.safeParse(sample.value).success, key).toBe(true);
        } else {
          expect(json.example, key).toBeDefined();
          expect(spec.body.safeParse(json.example).success, key).toBe(true);
        }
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

it('confere todas as regras do catálogo e as opções clínicas do Swagger', async () => {
  const model = clinicalDocs['GET /care/templates']!.response!;
  for (const area of disciplines) expect(model.safeParse(catalog(area)).success, area).toBe(true);
  const doc = await generateDocument();
  const samples =
    doc.paths['/clinic/api/patients/{id}/encounters'].post.requestBody.content['application/json']
      .examples;
  for (const [name, area] of [
    ['livre', null],
    ['fisioterapia', 'Fisioterapia'],
    ['nutricao', 'Nutrição'],
    ['psicoterapia', 'Psicoterapia'],
    ['psicoterapia', 'Psicologia'],
    ['psicoterapia', 'Medicina'],
    ['psicoterapia', 'Psiquiatria'],
    ['farmacia', 'Farmácia'],
    ['enfermagem', 'Enfermagem (enfermeiro)'],
    ['checagem', 'Enfermagem (técnico)'],
    ['checagem', 'Enfermagem (auxiliar)'],
    ['odontologia', 'Odontologia'],
    ['ocupacional', 'Terapia ocupacional'],
  ] as const) {
    const { template, fields, modality } = samples[name].value;
    const allowed = catalog(area).find((item) => item.title === template);
    expect(allowed).toBeDefined();
    for (const key of Object.keys(fields)) expect(allowed!.fields).toContain(key);
    expect(encounterIssue(template, modality, fields)).toBeUndefined();
  }
});

it('descreve separadamente versões, adendos e anotações privadas', async () => {
  const doc = await generateDocument();
  const base = '/clinic/api/patients/{id}/';
  const row = (path: string) =>
    doc.paths[base + path].get.responses[200].content['application/json'].schema.properties.items
      .items;
  for (const route of ['encounters', 'restricted-notes']) {
    const operation = doc.paths[base + route + '/{entryId}'].get;
    expect(operation.responses[200].content['application/json'].schema).toEqual(row(route));
    expect(operation.responses[403]).toBeDefined();
    expect(operation.responses[404]).toBeDefined();
    expect(operation.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'entryId', required: true, in: 'path' }),
      ]),
    );
  }
  const shared = row('encounters');
  expect(shared.required).toEqual(
    expect.arrayContaining(['id', 'createdAt', 'version', 'professionalId', 'data']),
  );
  expect(shared.properties.data.required).toEqual(expect.arrayContaining(['patientId', 'body']));
  expect(shared.properties.data.required).not.toContain('encounter');
  expect(shared.properties.data.properties.amendmentOf.format).toBe('uuid');
  expect(
    shared.properties.data.properties.encounter.properties.fields.additionalProperties.type,
  ).toBe('string');
  const restricted = row('restricted-notes').properties.data;
  expect(restricted.properties.encounter).toBeUndefined();
  expect(restricted.required).toEqual(expect.arrayContaining(['author', 'body']));
});

it('exemplos do Swagger percorrem o ciclo de pesquisa e descrevem a agenda sem dados do plano', async () => {
  const doc = await generateDocument();
  const base = '/clinic/api/research';
  const examples = doc.paths[base].post.requestBody.content['application/json'].examples;
  let snapshot: ResearchSnapshot | undefined;
  for (const action of [
    'register',
    'approval',
    'check',
    'suspend',
    'amend',
    'rejection',
    'close',
  ]) {
    const value = researchInput.parse(examples[action].value);
    expect(value.action).toBe(action);
    if (value.action !== 'register') expect(value.previousId).toBe(snapshot?.event.requestId);
    snapshot = nextResearch(value, 'Autor fictício', snapshot);
  }
  expect(snapshot?.status).toBe('closed');
  const agenda = doc.paths[base + '/reviews'].get;
  expect(agenda.parameters).toEqual(
    expect.arrayContaining(
      ['asOf', 'through'].map((name) =>
        expect.objectContaining({ name, required: true, in: 'query' }),
      ),
    ),
  );
  const response = agenda.responses[200].content['application/json'].schema.properties;
  expect(response.items.maxItems).toBe(50);
  expect(response.items.items.properties).not.toHaveProperty('plan');
  expect(response.totals.required.sort()).toEqual(['overdue', 'today', 'upcoming']);
});

it('documenta filtros de vencimento e a elegibilidade do responsável na fila', async () => {
  const doc = await generateDocument();
  const queue = doc.paths['/clinic/api/care/follow-ups'].get;
  for (const name of ['dueFrom', 'dueTo', 'unavailable']) {
    expect(queue.parameters).toContainEqual(
      expect.objectContaining({ name, in: 'query', required: false }),
    );
  }
  const row = queue.responses[200].content['application/json'].schema.properties.items.items;
  expect(row.properties.available.type).toBe('boolean');
  expect(row.required).toContain('available');
});
