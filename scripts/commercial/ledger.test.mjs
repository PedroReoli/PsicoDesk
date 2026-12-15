import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { ledger, validateLicense } from './ledger.mjs';

test('vencimento ancorado no dia 31 e geração idempotente', () => {
  const db = ledger(':memory:', '2028-03-31');
  try {
    assert.equal(db.create('demo', 'premium', 5000, '2028-01-31'), 3);
    assert.equal(db.generate(), 0);
    assert.deepEqual(
      db.invoices().map((i) => i.due),
      ['2028-03-31', '2028-02-29', '2028-01-31'],
    );
    for (const invalid of ['0', '1.5', '-1', '1e2'])
      assert.throws(() => db.create('teste', 'local', invalid));
    assert.throws(() => db.create('teste', 'local', 123, '2028-02-30'));
    assert.throws(() => db.create('teste', 'falso', 123));
    assert.equal(db.accounts().length, 1);
  } finally {
    db.close();
  }
});
test('licença vinculada ao dispositivo e ao período pago', () => {
  const db = ledger(':memory:', '2028-04-01');
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  try {
    db.create('demo', 'clinica', 900);
    const id = db.invoices()[0].id;
    assert.throws(() => db.license('demo', 'estacao', privateKey));
    db.pay(id);
    assert.throws(() => db.pay(id));
    const file = db.license('demo', 'estacao', privateKey);
    const data = validateLicense(file, 'estacao', publicKey, '2028-04-30');
    assert.equal(data.plan, 'clinica');
    assert.throws(() => validateLicense(file, 'outra', publicKey, '2028-04-30'));
    assert.throws(() => validateLicense(file, 'estacao', publicKey, '2028-05-01'));
    assert.throws(() => validateLicense(file, 'estacao', publicKey, '2028-03-31'));
    const fake = {
      ...file,
      payload: Buffer.from(JSON.stringify({ ...data, plan: 'premium' })).toString('base64url'),
    };
    assert.throws(() => validateLicense(fake, 'estacao', publicKey, '2028-04-30'));
    db.stop('demo');
    assert.throws(() => db.license('demo', 'estacao', privateKey));
    assert.deepEqual(
      db.history().map((e) => e.operation),
      ['stop', 'issue', 'pay', 'create'],
    );
  } finally {
    db.close();
  }
});
test('o desktop reconhece a licença do emissor e rejeita outra chave', async () => {
  const { verifySubscription } =
    await import('../../apps/desktop/src/features/settings/license.ts');
  const keys = generateKeyPairSync('ed25519');
  const encode = (key) => key.export({ format: 'der', type: 'spki' }).toString('base64');
  const db = ledger(':memory:', '2028-01-02');
  try {
    db.create('demo', 'local', 8000);
    db.pay(db.invoices()[0].id);
    const text = JSON.stringify(db.license('demo', 'pc01', keys.privateKey));
    assert.deepEqual(await verifySubscription(text, 'pc01', encode(keys.publicKey), '2028-01-02'), {
      plan: 'local',
      until: '2028-02-02',
    });
    await assert.rejects(
      verifySubscription(
        text,
        'pc01',
        encode(generateKeyPairSync('ed25519').publicKey),
        '2028-01-02',
      ),
    );
    await assert.rejects(verifySubscription(text, 'pc02', encode(keys.publicKey), '2028-01-02'));
    await assert.rejects(verifySubscription(text, 'pc01', encode(keys.publicKey), '2028-02-02'));
  } finally {
    db.close();
  }
});
test('relatório separa vencidas, liquidadas e futuras', async () => {
  const { panel } = await import('./panel.mjs');
  const db = ledger(':memory:', '2028-04-02');
  try {
    db.create('demo', 'local', 1200, '2028-03-01');
    db.create('futuro', 'premium', 9900, '2028-05-01');
    db.pay(db.invoices()[0].id);
    const html = panel(db.accounts(), db.invoices(), '2028-04-02');
    assert.match(html, /Vencida/);
    assert.match(html, /Agendada/);
    assert.match(html, /Recebida em 02\/04\/2028/);
    assert.doesNotMatch(html, /<script/);
  } finally {
    db.close();
  }
});
test('menu converte reais em centavos e respeita cancelamentos', async () => {
  const { manage } = await import('./menu.mjs');
  const inputs = [
    '1',
    'teste',
    'premium',
    '89,5',
    '',
    'SIM',
    '3',
    'fatura',
    'não',
    '7',
    'teste',
    '',
    '0',
  ];
  const calls = [];
  await manage({
    ask: async () => inputs.shift(),
    display: () => {},
    execute: (...args) => calls.push(args),
  });
  assert.deepEqual(calls, [['cadastrar', ['teste', 'premium', '8950']]]);
});
