import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const root = process.argv[2];
const manifest = new URL(process.env.HEALTHLY_UPDATE_MANIFEST);
assert.ok(
  manifest.protocol === 'https:' &&
    !manifest.username &&
    !manifest.password &&
    !manifest.hash &&
    !manifest.search &&
    manifest.pathname.endsWith('/latest.json'),
  'Defina a URL HTTPS de latest.json.',
);
const { version } = JSON.parse(
  await readFile(new URL('../apps/desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8'),
);
const folder = join(root, 'nsis');
const files = (await readdir(folder)).filter((file) => file.endsWith('.exe'));
assert.equal(files.length, 1, 'Esperado um único instalador NSIS.');
const name = files[0];
assert.ok(
  name.includes('_x64') && name.includes('_' + version + '_'),
  'Confira a versão e arquitetura do instalador.',
);
const signature = (await readFile(join(folder, name + '.sig'), 'utf8')).trim();
const comment = Buffer.from(signature, 'base64')
  .toString('utf8')
  .split('\n')
  .find((line) => line.startsWith('trusted comment:'));
assert.ok(
  comment?.split(/\s+/).includes('version:' + version),
  'A assinatura precisa vincular a versão do aplicativo.',
);
const url = new URL(encodeURIComponent(name), manifest).href;
await writeFile(
  join(root, 'latest.json'),
  JSON.stringify({ version, platforms: { 'windows-x86_64': { url, signature } } }, null, 2) + '\n',
);
