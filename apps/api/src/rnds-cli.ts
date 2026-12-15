import { readFile, open, stat, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { inspectBundle, sendHomologation } from './clinic/rnds.js';
async function main() {
  const [action, path, approved] = process.argv.slice(2);
  if (!path || !['conferir', 'homologar'].includes(action ?? '')) {
    console.log('npm run rnds -- conferir bundle.json | homologar bundle.json SHA256');
    process.exitCode = 1;
    return;
  }
  if ((await stat(path)).size > 1000000) throw Error();
  const raw = JSON.parse(await readFile(path, 'utf8'));
  const result = inspectBundle(raw);
  if (action === 'conferir') {
    console.log(
      'Pré-conferência estrutural. Valide também o perfil oficial. Recursos',
      result.resources,
      'SHA-256',
      result.sha256,
    );
    return;
  }
  if (!approved || result.sha256 !== approved || process.env.RNDS_DADOS_SINTETICOS !== 'SIM')
    throw Error();
  const creds = {
    cns: process.env.RNDS_CNS ?? '',
    pfx: await readFile(process.env.RNDS_PFX_FILE ?? ''),
    passphrase: process.env.RNDS_PFX_PASSWORD ?? '',
  };
  const dir = join(homedir(), '.healthly-rnds');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const key = createHash('sha256')
    .update(JSON.stringify([raw.identifier.system, raw.identifier.value]))
    .digest('hex');
  const file = await open(join(dir, key + '.jsonl'), 'wx', 0o600);
  try {
    await file.writeFile(
      JSON.stringify({ sha256: approved, at: new Date().toISOString(), state: 'pending' }) + '\n',
    );
    await file.sync();
    const receipt = await sendHomologation(raw, approved, creds);
    await file.writeFile(JSON.stringify(receipt) + '\n');
    await file.sync();
    console.log('Recibo de homologação registrado no diretório privado do operador.');
  } finally {
    await file.close();
  }
}
main().catch(() => {
  console.error(
    'Operação não confirmada. Confira o arquivo, credenciais e recibos em ~/.healthly-rnds antes de nova tentativa.',
  );
  process.exitCode = 1;
});
