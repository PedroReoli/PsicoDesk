import { z } from 'zod';
import { X509Certificate } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { errors } from '../domain/errors.js';

export const signInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['prepare', 'withdraw']) }),
  z.strictObject({
    action: z.literal('publish'),
    signature: z
      .string()
      .min(80)
      .max(96000)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
    confirmRecipient: z.literal(true),
  }),
]);

// Trust is provisioned out of band per clinic and author. Never accept a pin from the request.
export async function verifyCMS(document: string, signature: string, expected?: string) {
  if (!expected || !/^[0-9a-f]{64}$/i.test(expected))
    throw errors.conflict('Certificado do autor ainda não cadastrado.');
  const directory = await mkdtemp(join(tmpdir(), 'healthly-'));
  try {
    const bytes = Buffer.from(signature, 'base64');
    if (bytes.toString('base64') !== signature)
      throw errors.badRequest('Formato de assinatura inválido.');
    await writeFile(join(directory, 'signature.der'), bytes, { mode: 0o600 });
    const content = Buffer.from(document);
    await writeFile(join(directory, 'original'), content, { mode: 0o600 });
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        'openssl',
        [
          'cms',
          '-verify',
          '-binary',
          '-inform',
          'DER',
          '-in',
          'signature.der',
          '-content',
          'original',
          '-noverify',
          '-signer',
          'signer.pem',
        ],
        {
          cwd: directory,
          timeout: 5000,
          stdio: ['ignore', 'pipe', 'ignore'],
          env: { PATH: process.env.PATH },
        },
      );
      let length = 0,
        valid = true;
      child.stdout.on('data', (buf: Buffer) => {
        if (!buf.equals(content.subarray(length, length + buf.length))) valid = false;
        length += buf.length;
      });
      child.on('error', () => reject(errors.unavailable()));
      child.on('close', (code) =>
        code === 0 && valid && length === content.length
          ? resolve()
          : reject(errors.badRequest('Assinatura incompatível com a versão revisada.')),
      );
    });
    const pem = await readFile(join(directory, 'signer.pem'), 'utf8');
    if (pem.split('BEGIN CERTIFICATE').length !== 2) throw errors.forbidden();
    const cert = new X509Certificate(pem);
    const fingerprint = cert.fingerprint256.replaceAll(':', '').toLowerCase();
    if (
      cert.ca ||
      fingerprint !== expected.toLowerCase() ||
      Date.parse(cert.validFrom) > Date.now() ||
      Date.parse(cert.validTo) <= Date.now()
    )
      throw errors.forbidden();
    return fingerprint;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
