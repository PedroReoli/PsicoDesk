import { constants, openSync, fstatSync, readFileSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../', import.meta.url)));
const problems = [];
function read(name) {
  let fd;
  try {
    fd = openSync(
      join(root, name),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 131072) throw new Error();
    if ((stat.mode & 0o077) !== 0)
      problems.push(name + ' precisa de permissões restritas ao proprietário.');
    const raw = readFileSync(fd, 'utf8');
    // Never source .release.env, run a child process or echo configuration values.
    const seen = new Set();
    for (const match of raw.matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/gm)) {
      if (seen.has(match[1])) problems.push(name + ' contém uma variável duplicada.');
      seen.add(match[1]);
    }
    return parseEnv(raw);
  } catch {
    problems.push(name + ' ausente, ilegível, simbólico ou inválido.');
    return {};
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
function requireFields(env, names) {
  for (const name of names) {
    const value = env[name];
    if (
      !value?.trim() ||
      /example\.invalid|replace-|inject-|age1replace|\$\(|\$\{|\x60/i.test(value)
    )
      problems.push(name + ' ausente, com exemplo ou sem valor literal verificável.');
  }
}
const env = read('.env.production');
const release = read('.release.env');
requireFields(env, [
  'API_DOMAIN',
  'ACME_EMAIL',
  'DATABASE_URL',
  'JWT_SECRET',
  'DEVICE_SECRET_PEPPER',
  'CLINIC_DATA_KEY',
  'S3_REGION',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
]);
requireFields(release, [
  'SMOKE_BASE_URL',
  'DEPLOY_IMAGE_REPOSITORY',
  'PGSERVICE',
  'PGSERVICEFILE',
  'PGPASSFILE',
  'BACKUP_DIR',
  'BACKUP_AGE_RECIPIENT',
  'BACKUP_REMOTE',
  'RCLONE_CONFIG',
]);
function https(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
      ? url
      : null;
  } catch {
    return null;
  }
}
const smoke = https(release.SMOKE_BASE_URL);
if (!smoke || smoke.host !== env.API_DOMAIN || smoke.pathname !== '/')
  problems.push('SMOKE_BASE_URL deve apontar para a origem HTTPS de API_DOMAIN.');
if (env.S3_ENDPOINT && !https(env.S3_ENDPOINT))
  problems.push('S3_ENDPOINT deve usar HTTPS sem credenciais na URL.');
if (!/^postgres(?:ql)?:\/\//.test(env.DATABASE_URL ?? ''))
  problems.push('DATABASE_URL deve usar PostgreSQL.');
if (!/^[a-f0-9]{64}$/i.test(env.CLINIC_DATA_KEY ?? ''))
  problems.push('CLINIC_DATA_KEY deve conter 64 dígitos hexadecimais.');
for (const name of ['JWT_SECRET', 'DEVICE_SECRET_PEPPER'])
  if ((env[name] ?? '').length < 32) problems.push(name + ' precisa de pelo menos 32 caracteres.');
const secrets = [
  env.CLINIC_DATA_KEY,
  env.JWT_SECRET,
  env.DEVICE_SECRET_PEPPER,
  env.S3_SECRET_ACCESS_KEY,
].filter(Boolean);
if (new Set(secrets).size !== secrets.length)
  problems.push('Há reutilização entre segredos de funções distintas.');
if (release.MIGRATION_DATABASE_URL && !release.CLINIC_RUNTIME_ROLE)
  problems.push('Defina CLINIC_RUNTIME_ROLE para conceder acesso após a migração separada.');
if (release.MIGRATION_DATABASE_URL && release.MIGRATION_DATABASE_URL === env.DATABASE_URL)
  problems.push('A migração separada reutiliza a conexão da API.');
for (const problem of problems) console.error('Revisar · ' + problem);
console.log(
  problems.length
    ? 'Pendências de configuração · ' + problems.length
    : 'Verificação estática concluída sem pendências detectadas.',
);
process.exitCode = problems.length ? 1 : 0;
