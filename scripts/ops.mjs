import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const windows = process.platform === 'win32';
const npm = windows ? 'npm.cmd' : 'npm';
const commands = {
  'vps-security': 'Verificar configuração da clínica sem imprimir credenciais',
  'vps-status': 'Conferir API e portal por HTTPS',
  'vps-versions': 'Mostrar imagens atual e anterior da VPS',
  'vps-check': 'Validar implantação da clínica sem publicar',
  'vps-deploy': 'Publicar atualização da clínica por digest',
  'check-layout': 'Compilar desktop e testar acesso e contraste em Chromium',
  openapi: 'Gerar Swagger completo sem conectar ao banco',
  doctor: 'Conferir ferramentas e configuração local',
  desktop: 'Executar o desktop Tauri no Windows',
  mobile: 'Iniciar o Expo',
  'local-init': 'Gerar configuração Docker com segredos locais',
  'local-up': 'Iniciar API, PostgreSQL e S3 locais',
  'local-status': 'Consultar o estado dos contêineres locais',
  'local-logs': 'Acompanhar logs do Compose local',
  'local-down': 'Desligar o Compose local preservando os volumes',
  migrate: 'Executar migrations locais',
  deploy: 'Publicar uma imagem por digest na VPS',
  rollback: 'Restaurar a imagem anterior na VPS',
  backup: 'Criar um dump PostgreSQL local',
  'backup-offsite': 'Cifrar e enviar um dump externo ao cofre',
  'backup-bucket': 'Copiar objetos S3 para um cofre externo',
  'restore-verify': 'Restaurar um dump em banco descartável',
  'audit-archive': 'Arquivar eventos vencidos e removê-los após conferir a cópia',
  'audit-verify': 'Conferir um arquivo cifrado da trilha de auditoria',
  'audit-monitor': 'Verificar falhas recentes de auditoria da API',
  'check-catalog': 'Conferir modelos e regras por profissão sem consultar pacientes',
};

function run(command, args, input = 'inherit') {
  return spawnSync(command, args, {
    cwd: root,
    stdio: input,
    // cmd.exe is needed only for the fixed npm.cmd invocations below.
    shell: windows && command === npm,
  });
}

function doctor() {
  const checks = [
    ['Node.js', process.execPath, ['--version']],
    ['npm', npm, ['--version']],
    ['Docker Compose', 'docker', ['compose', 'version']],
    ['Acesso ao Docker', 'docker', ['info', '--format', '{{.ServerVersion}}']],
    ['Rust', 'rustc', ['--version']],
    ['Cargo', 'cargo', ['--version']],
    ['JDK para Android', 'javac', ['-version']],
    ...(process.platform === 'darwin'
      ? [
          ['Xcode para iOS', 'xcodebuild', ['-version']],
          ['CocoaPods', 'pod', ['--version']],
        ]
      : []),
    ...(windows ? [['Strawberry Perl', 'perl', ['--version']]] : []),
  ];
  for (const [name, command, args] of checks) {
    const result = run(command, args, 'pipe');
    const stream = result.stdout?.length ? result.stdout : result.stderr;
    const version = stream?.toString().trim().split(/\r?\n/).find(Boolean);
    console.log(`${name} — ${result.status === 0 ? version : 'indisponível'}`);
  }
  const [node] = process.versions.node.split('.').map(Number);
  const npmVersion = run(npm, ['--version'], 'pipe').stdout?.toString();
  if (node < 24 || Number.parseInt(npmVersion ?? '0', 10) < 11)
    console.log('Use Node.js 24 ou superior com npm 11 ou superior.');
  if (windows)
    console.log('Para Tauri, confira Visual Studio Build Tools com Desktop development with C++.');
  const androidSdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT].some(
    (path) => path && existsSync(path),
  );
  console.log(`Android SDK — ${androidSdk ? 'configurado' : 'confira ANDROID_HOME'}`);
  for (const file of ['node_modules', 'apps/api/.env.compose', 'apps/mobile/.env.local']) {
    console.log(
      `${file} — ${existsSync(new URL(`../${file}`, import.meta.url)) ? 'presente' : 'ausente'}`,
    );
  }
}

function initializeLocal() {
  const destination = new URL('../apps/api/.env.compose', import.meta.url);
  const secret = () => randomBytes(32).toString('base64url');
  const settings = {
    POSTGRES_DB: 'healthly',
    POSTGRES_USER: 'healthly_api',
    POSTGRES_PASSWORD: secret(),
    MINIO_ROOT_USER: 'healthly_local_admin',
    MINIO_ROOT_PASSWORD: secret(),
    MINIO_KMS_SECRET_KEY: `local:${randomBytes(32).toString('base64')}`,
    S3_BUCKET: 'healthly-private-local',
    JWT_SECRET: secret(),
    DEVICE_SECRET_PEPPER: secret(),
  };
  const contents = Object.entries(settings)
    .map(([name, value]) => `${name}=${value}`)
    .join('\n');
  try {
    writeFileSync(destination, `${contents}\n`, { mode: 0o600, flag: 'wx' });
    console.log('apps/api/.env.compose criado com segredos locais.');
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    console.log('apps/api/.env.compose já existe.');
  }
}

let [action, ...args] = process.argv.slice(2);
if (!action && process.stdin.isTTY) {
  const menu = Object.entries(commands);
  menu.forEach(([name, description], index) =>
    console.log(`${index + 1}. ${name} — ${description}`),
  );
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  action = menu[Number(await prompt.question('Operação (vazio para sair) ')) - 1]?.[0];
  if (['deploy', 'vps-check', 'vps-deploy', 'restore-verify'].includes(action)) {
    args = [
      await prompt.question(
        action === 'restore-verify' ? 'Caminho do dump ' : 'Imagem por digest ',
      ),
    ];
  }
  prompt.close();
  if (!action) process.exit(0);
}

const localCompose = [
  'compose',
  '--env-file',
  'apps/api/.env.compose',
  '-f',
  'apps/api/compose.dev.yaml',
];
const localDocker = {
  'local-status': ['ps'],
  'local-logs': ['logs', '--follow'],
  'local-down': ['down'],
};
const scripts = {
  'local-up': 'start-local',
  migrate: 'migrate',
  deploy: 'deploy',
  rollback: 'rollback',
  backup: 'backup-postgres',
  'backup-offsite': 'backup-offsite',
  'backup-bucket': 'backup-bucket',
  'restore-verify': 'verify-restore',
  'audit-archive': 'archive-audit',
  'audit-verify': 'verify-audit-archive',
  'audit-monitor': 'monitor-audit',
};

const vps = {
  'vps-security': 'seguranca',
  'vps-status': 'status',
  'vps-versions': 'versoes',
  'vps-check': 'conferir',
  'vps-deploy': 'publicar',
};
if (Object.hasOwn(vps, action)) {
  if (windows) {
    console.error('Use WSL ou um host Linux.');
    process.exitCode = 1;
  } else {
    const base = process.env.HEALTHLY_OPS_DIR || '/srv/healthly-api/ops';
    if (
      !base.startsWith('/') ||
      args.length !== (['vps-check', 'vps-deploy'].includes(action) ? 1 : 0)
    ) {
      console.error('Confira o diretório absoluto e os argumentos da operação.');
      process.exitCode = 2;
    } else {
      const result = run(base + '/scripts/deploy-clinica.sh', [vps[action], ...args]);
      if (result.error) console.error('Confira a instalação e as permissões de HEALTHLY_OPS_DIR.');
      process.exitCode = result.status ?? 1;
    }
  }
} else if (action === 'doctor') doctor();
else if (action === 'check-catalog')
  process.exitCode = run(process.execPath, ['scripts/check-catalog.mjs']).status ?? 1;
else if (action === 'check-layout') {
  const build = run(npm, ['run', 'build', '--workspace', '@healthly/desktop']);
  process.exitCode = build.status === 0
    ? run(process.execPath, ['scripts/check-layout.mjs']).status ?? 1
    : build.status ?? 1;
} else if (action === 'openapi') process.exitCode = run(npm, ['run', 'openapi']).status ?? 1;
else if (action === 'local-init') initializeLocal();
else if (action === 'desktop' || action === 'mobile') {
  process.exitCode = run(npm, ['run', action === 'desktop' ? 'dev' : 'dev:mobile']).status ?? 1;
} else if (Object.hasOwn(localDocker, action)) {
  process.exitCode = run('docker', [...localCompose, ...localDocker[action]]).status ?? 1;
} else if (Object.hasOwn(scripts, action)) {
  if (windows) {
    console.error('Execute esta operação no WSL ou em um host Linux.');
    process.exitCode = 1;
  } else {
    process.exitCode = run(`./apps/api/ops/scripts/${scripts[action]}.sh`, args).status ?? 1;
  }
} else {
  for (const [name, description] of Object.entries(commands))
    console.log(`${name} — ${description}`);
  if (action && action !== '--help') process.exitCode = 2;
}
