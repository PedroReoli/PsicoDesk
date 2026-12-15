import { it, expect } from 'vitest';
import { inspectBundle, sendHomologation } from './rnds.js';
const raw = {
  resourceType: 'Bundle',
  type: 'document',
  timestamp: '2026-01-01T00:00:00Z',
  identifier: {
    system: 'http://www.saude.gov.br/fhir/r4/NamingSystem/BRRNDS-1234',
    value: 'teste',
  },
  entry: [
    {
      fullUrl: 'urn:uuid:10000000-0000-4000-8000-000000000001',
      resource: {
        resourceType: 'Composition',
        status: 'final',
        meta: { profile: ['https://example.org/test'] },
      },
    },
  ],
};
const credentials = { pfx: Buffer.from('teste'), passphrase: 'teste', cns: '123456789012345' };
it('recusa referências ausentes, duplicação e arquivo divergente', async () => {
  expect(() => inspectBundle({ ...raw, entry: [...raw.entry, ...raw.entry] })).toThrow();
  expect(() => inspectBundle({ ...raw, subject: { reference: 'urn:uuid:missing' } })).toThrow();
  await expect(
    sendHomologation(raw, 'unapproved', credentials, async () => {
      throw Error('network');
    }),
  ).rejects.toThrow(/hash/);
});
it('usa o token no envio e exige o recibo de criação', async () => {
  const { sha256 } = inspectBundle(raw);
  const call = async (auth: boolean, _credentials: unknown, bearer?: string, body?: string) => {
    if (auth) return { status: 200, body: JSON.stringify({ access_token: 'demo' }) };
    expect(bearer).toBe('demo');
    expect(JSON.parse(body!)).toEqual(raw);
    return { status: 201, location: 'urn:demo', body: '' };
  };
  expect((await sendHomologation(raw, sha256, credentials, call)).location).toBe('urn:demo');
  await expect(
    sendHomologation(raw, sha256, credentials, async (auth) =>
      auth ? call(true, null) : { status: 201, body: '' },
    ),
  ).rejects.toThrow(/recibo/);
});
