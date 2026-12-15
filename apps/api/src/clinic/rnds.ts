import { request } from 'node:https';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { errors } from '../domain/errors.js';

const entry = z.looseObject({
  fullUrl: z.string().min(1),
  resource: z.looseObject({ resourceType: z.string().min(1) }),
});
export const rndsBundle = z.looseObject({
  resourceType: z.literal('Bundle'),
  type: z.literal('document'),
  timestamp: z.iso.datetime({ offset: true }),
  identifier: z.looseObject({
    system: z
      .string()
      .regex(/^http:\/\/www\.saude\.gov\.br\/fhir\/r4\/NamingSystem\/BRRNDS-[0-9]+$/),
    value: z.string().trim().min(1).max(128),
  }),
  entry: z.array(entry).min(1).max(500),
});
export function inspectBundle(raw: unknown) {
  const bundle = rndsBundle.parse(raw);
  const first = bundle.entry[0]!.resource;
  if (
    first.resourceType !== 'Composition' ||
    first.status !== 'final' ||
    new Set(bundle.entry.map((e) => e.fullUrl)).size !== bundle.entry.length
  )
    throw errors.badRequest('Confira Composition final e referências únicas.');
  const urls = new Set(bundle.entry.map((e) => e.fullUrl));
  const check = (value: unknown, depth = 0) => {
    if (depth > 60) throw errors.badRequest('Estrutura profunda demais.');
    if (value && typeof value === 'object')
      for (const [key, v] of Object.entries(value)) {
        if (
          key === 'reference' &&
          typeof v === 'string' &&
          v.startsWith('urn:uuid:') &&
          !urls.has(v)
        )
          throw errors.badRequest('Referência local sem recurso correspondente.');
        check(v, depth + 1);
      }
  };
  check(bundle);
  const profile = z.looseObject({ profile: z.array(z.url()).min(1) }).parse(first.meta).profile[0]!;
  const sha256 = createHash('sha256').update(JSON.stringify(raw)).digest('hex');
  return { sha256, profile, resources: bundle.entry.length };
}

type Reply = { status: number; body: string; location?: string | undefined };
type Credentials = { pfx: Buffer; passphrase: string; cns: string };
type Transport = (
  auth: boolean,
  credentials: Credentials,
  bearer?: string,
  body?: string,
) => Promise<Reply>;
const transport: Transport = (auth, credentials, bearer, body) =>
  new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: auth ? 'ehr-auth-hmg.saude.gov.br' : 'ehr-services-hmg.saude.gov.br',
        path: auth ? '/api/token' : '/api/fhir/r4/Bundle',
        method: auth ? 'GET' : 'POST',
        agent: false,
        rejectUnauthorized: true,
        signal: AbortSignal.timeout(30000),
        ...(auth
          ? { pfx: credentials.pfx, passphrase: credentials.passphrase }
          : {
              headers: {
                Authorization: credentials.cns,
                'X-Authorization-Server': 'Bearer ' + bearer,
                'Content-Type': 'application/fhir+json',
              },
            }),
      },
      (res) => {
        let output = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          output += chunk;
          if (output.length > 1000000) res.destroy(errors.unavailable());
        });
        res.on('error', reject);
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            body: output,
            location: res.headers.location ?? res.headers['content-location'],
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });

export async function sendHomologation(
  raw: unknown,
  approvedHash: string,
  credentials: Credentials,
  call: Transport = transport,
) {
  const body = JSON.stringify(raw);
  const { sha256 } = inspectBundle(raw);
  if (
    approvedHash !== sha256 ||
    !/^\d{15}$/.test(credentials.cns) ||
    !credentials.pfx.length ||
    !credentials.passphrase
  )
    throw errors.badRequest('Confira credenciais e hash do arquivo.');
  const auth = await call(true, credentials);
  if (auth.status !== 200) throw errors.unauthenticated();
  const access = z
    .string()
    .regex(/^[A-Za-z0-9._~+\/=\-]+$/)
    .parse(JSON.parse(auth.body).access_token);
  const response = await call(false, credentials, access, body);
  if (response.status !== 201 || !response.location)
    throw errors.conflict(
      'Sem recibo confirmado. Confira o identificador na RNDS antes de repetir.',
    );
  return {
    sha256,
    location: response.location,
    environment: 'homologacao',
    at: new Date().toISOString(),
  };
}
