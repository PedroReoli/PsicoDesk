import { it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyCMS } from './signature.js';
it('vincula a assinatura CMS ao conteúdo e ao certificado cadastrado', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'cms-test-'));
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-new',
        '-x509',
        '-nodes',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:P-256',
        '-addext',
        'basicConstraints=CA:FALSE',
        '-subj',
        '/CN=Teste',
        '-keyout',
        'key',
        '-out',
        'cert',
      ],
      { cwd, stdio: 'ignore' },
    );
    const fingerprint = new X509Certificate(readFileSync(join(cwd, 'cert'))).fingerprint256
      .replaceAll(':', '')
      .toLowerCase();
    const body = 'Documento sintético\n';
    const sig = execFileSync(
      'openssl',
      [
        'cms',
        '-sign',
        '-binary',
        '-signer',
        'cert',
        '-inkey',
        'key',
        '-outform',
        'DER',
        '-md',
        'sha256',
      ],
      { cwd, input: body },
    ).toString('base64');
    expect(await verifyCMS(body, sig, fingerprint)).toBe(fingerprint);
    await expect(verifyCMS(body + 'x', sig, fingerprint)).rejects.toThrow();
    await expect(verifyCMS(body, sig, 'a'.repeat(64))).rejects.toThrow();
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
