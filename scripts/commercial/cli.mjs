import { interactive } from './menu.mjs';
import { panel } from './panel.mjs';
import { generateKeyPairSync, createPublicKey } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, lstatSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { ledger, validateLicense } from './ledger.mjs';
const [command, ...args] = process.argv.slice(2);
const dir = process.env.HEALTHLY_COMMERCIAL_DIR || join(homedir(), '.healthly-commercial');
const key = join(dir, 'issuer.pem');
const store = join(dir, 'commercial.sqlite');
const save = (path, content) => writeFileSync(path, content, { mode: 0o600, flag: 'wx' });
const help = `Healthly • Gestão comercial
  iniciar
  gerenciar
  chave-publica
  relatorio ARQUIVO_HTML
  cadastrar CLIENTE local|clinica|premium CENTAVOS [AAAA-MM-DD]
  gerar
  painel
  receber FATURA
  encerrar CLIENTE
  emitir CLIENTE INSTALACAO ARQUIVO
  validar INSTALACAO ARQUIVO CHAVE_PUBLICA
  stripe-checkout CLIENTE local|clinica|premium CENTAVOS
  stripe-sincronizar CLIENTE
  stripe-status
  historico`;
function run(command, args) {
  if (!command || command === 'ajuda') return console.log(help);
  if (command === 'validar' && args.length === 3) {
    const publicKey = createPublicKey(readFileSync(args[2]));
    if (publicKey.asymmetricKeyType !== 'ed25519') throw new Error('Chave pública inválida.');
    return console.table([
      validateLicense(JSON.parse(readFileSync(args[1], 'utf8')), args[0], publicKey),
    ]);
  }
  process.umask(0o077);
  if (command === 'iniciar') mkdirSync(dir, { mode: 0o700, recursive: true });
  const info = lstatSync(dir);
  if (
    !info.isDirectory() ||
    (process.platform !== 'win32' && (info.mode & 0o077 || info.uid !== process.getuid()))
  )
    throw new Error('Use um diretório privado do operador.');
  if (command === 'iniciar') {
    if (existsSync(store) || existsSync(key) || existsSync(join(dir, 'public.pem')))
      throw new Error('Instalação existente. Preserve as chaves originais.');
    const pair = generateKeyPairSync('ed25519');
    save(key, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    save(join(dir, 'public.pem'), pair.publicKey.export({ type: 'spki', format: 'pem' }));
    ledger(store).close();
    return console.log('Cadastro inicializado em', dir);
  }
  if (!existsSync(store)) throw new Error('Cadastro ausente. Confira o diretório ou use iniciar.');
  if (command === 'chave-publica' && !args.length)
    return console.log(
      createPublicKey(readFileSync(join(dir, 'public.pem')))
        .export({ type: 'spki', format: 'der' })
        .toString('base64'),
    );
  const db = ledger(store);
  if (command === 'emitir' && args.length === 3 && db.stripeAccount(args[0])) {
    return import('./stripe.mjs')
      .then(async ({ stripeCommand }) => {
        if (!db.stripeAccount(args[0]).live)
          throw new Error('Contratos de teste não emitem licenças.');
        await stripeCommand(db, 'stripe-sincronizar', [args[0]]);
        if (existsSync(args[2])) throw new Error('Escolha um novo arquivo.');
        save(args[2], JSON.stringify(db.license(args[0], args[1], readFileSync(key))));
        console.log('Licença emitida.');
      })
      .finally(() => db.close());
  }
  if (command === 'stripe-checkout' || command === 'stripe-sincronizar') {
    return import('./stripe.mjs')
      .then(({ stripeCommand }) => stripeCommand(db, command, args))
      .finally(() => db.close());
  }
  try {
    if (command === 'stripe-status' && !args.length) return console.table(db.stripeAccounts());
    if (command === 'relatorio' && args.length === 1)
      return save(args[0], panel(db.accounts(), db.invoices()));
    if (command === 'cadastrar' && [3, 4].includes(args.length))
      return console.log('Novas mensalidades', db.create(...args));
    if (command === 'gerar' && !args.length)
      return console.log('Novas mensalidades', db.generate());
    if (command === 'receber' && args.length === 1) {
      db.pay(args[0]);
      return console.log('Recebimento registrado.');
    }
    if (command === 'encerrar' && args.length === 1) {
      db.stop(args[0]);
      return console.log('Geração futura encerrada.');
    }
    if (command === 'historico' && !args.length) return console.table(db.history());
    if (command === 'emitir' && args.length === 3) {
      if (existsSync(args[2])) throw new Error('Escolha um novo arquivo.');
      const signed = db.license(args[0], args[1], readFileSync(key));
      save(args[2], JSON.stringify(signed));
      return console.log('Licença emitida.');
    }
    if (command === 'painel' && !args.length) {
      const money = (cents) =>
        new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
      const today = new Date().toISOString().slice(0, 10);
      const invoices = db.invoices();
      console.table(
        db.accounts().map((a) => ({
          cliente: a.id,
          plano: a.plan,
          inicio: a.start,
          mensalidade: money(a.cents),
          encerramento: a.stopped ?? '—',
        })),
      );
      console.table(
        invoices.map((i) => ({
          fatura: i.id,
          cliente: i.account,
          vencimento: i.due,
          valor: money(i.cents),
          situacao: i.paid ? 'Recebida' : i.due < today ? 'Vencida' : 'Em aberto',
        })),
      );
      console.log(
        'Saldo a receber',
        money(invoices.reduce((total, i) => total + (i.paid ? 0 : i.cents), 0)),
      );
      return;
    }
    throw new Error(help);
  } finally {
    db.close();
  }
}
try {
  if (command === 'gerenciar' && !args.length) await interactive(run);
  else await run(command, args);
} catch (error) {
  console.error(
    error.code === 'ENOENT'
      ? 'Arquivo ausente. Confira o diretório, a instalação e o caminho informado.'
      : error.message,
  );
  process.exitCode = 1;
}
