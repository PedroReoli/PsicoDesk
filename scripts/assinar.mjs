import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash, X509Certificate } from 'node:crypto';
const [path, cert, key, hash, out] = process.argv.slice(2);
if (!path || !cert || !key || !hash || !out) {
  console.error('npm run assinar -- relatorio.json certificado.pem chave.pem SHA256 relatorio.p7s');
  process.exitCode = 1;
} else
  try {
    const original = readFileSync(path);
    const report = JSON.parse(original.toString());
    if (
      report.format !== 'healthly-report-v1' ||
      createHash('sha256').update(original).digest('hex') !== hash
    )
      throw Error();
    const fingerprint = new X509Certificate(readFileSync(cert)).fingerprint256
      .replaceAll(':', '')
      .toLowerCase();
    const signature = execFileSync(
      'openssl',
      [
        'cms',
        '-sign',
        '-binary',
        '-md',
        'sha256',
        '-outform',
        'DER',
        '-signer',
        cert,
        '-inkey',
        key,
      ],
      { input: original, stdio: ['pipe', 'pipe', 'inherit'] },
    );
    writeFileSync(out, signature, { mode: 0o600, flag: 'wx' });
    console.log(
      'Assinatura destacada gerada. Impressão digital SHA-256 do certificado',
      fingerprint,
    );
  } catch {
    console.error('Confira o SHA-256 do original, o certificado, a chave local e o destino novo.');
    process.exitCode = 1;
  }
