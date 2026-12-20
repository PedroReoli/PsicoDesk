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
    assert.equal(html.match(/<meter /g)?.length, 6);
    assert.match(html, /Recebido em 2028-04" value="1200"/);
    assert.match(html, /Contratos ativos por plano/);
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
import { provider } from './stripe.mjs';

test('Stripe reutiliza checkout, concilia uma vez e separa contratos de teste', async () => {
  const db = ledger(':memory:', '2028-01-10');
  try {
    let session,
      created = 0;
    const invoice = {
      id: 'in_demo',
      livemode: false,
      customer: 'cus_demo',
      parent: { subscription_details: { subscription: 'sub_demo' } },
      currency: 'brl',
      amount_paid: 9900,
      amount_remaining: 0,
      status: 'paid',
      billing_reason: 'subscription_create',
      status_transitions: { paid_at: Date.parse('2028-01-10') / 1000 },
      lines: {
        has_more: false,
        data: [
          {
            amount: 9900,
            parent: { subscription_item_details: { proration: false } },
            period: {
              start: Date.parse('2028-01-10') / 1000,
              end: Date.parse('2028-02-10') / 1000,
            },
          },
        ],
      },
    };
    const charge = {
      payment_intent: 'pi_demo',
      customer: 'cus_demo',
      livemode: false,
      currency: 'brl',
      amount_captured: 9900,
      paid: true,
      refunded: false,
      amount_refunded: 0,
      disputed: false,
    };
    const client = {
      invoicePayments: {
        list: async ({ invoice, status }) => ({
          data: [
            {
              invoice,
              status,
              amount_paid: 9900,
              currency: 'brl',
              livemode: false,
              payment: { type: 'payment_intent', payment_intent: 'pi_demo' },
            },
          ],
          has_more: false,
        }),
      },
      paymentIntents: {
        retrieve: async (id) => ({
          id,
          customer: 'cus_demo',
          livemode: false,
          status: 'succeeded',
          latest_charge: charge,
        }),
      },
      checkout: {
        sessions: {
          create: async (input, opts) => {
            created++;
            assert.equal(input.line_items[0].price_data.recurring.interval, 'month');
            assert.equal(input.line_items[0].price_data.unit_amount, 9900);
            assert.equal(opts.idempotencyKey, 'healthly-' + input.client_reference_id);
            assert.ok(!JSON.stringify(input).includes('cadastro-demo'));
            return (session = {
              ...input,
              id: 'cs_demo',
              livemode: false,
              url: 'https://checkout.stripe.com/test',
              status: 'open',
            });
          },
          retrieve: async () => session,
        },
      },
      subscriptions: {
        retrieve: async () => ({
          id: 'sub_demo',
          customer: 'cus_demo',
          metadata: session.metadata,
          status: 'active',
          livemode: false,
        }),
      },
      invoices: {
        list: async function* () {
          yield invoice;
        },
      },
    };
    const stripe = provider(db, client, false, 'https://example.org/retorno');
    const id = 'cadastro-demo';
    assert.equal(await stripe.checkout(id, 'premium', 9900), 'https://checkout.stripe.com/test');
    await stripe.checkout(id, 'premium', 9900);
    assert.equal(created, 1);
    await assert.rejects(stripe.sync(id));
    Object.assign(session, { status: 'complete', subscription: 'sub_demo', customer: 'cus_demo' });
    invoice.amount_paid = 1;
    await assert.rejects(stripe.sync(id));
    assert.equal(db.invoices().length, 0);
    invoice.amount_paid = 9900;
    assert.equal(await stripe.sync(id), 1);
    assert.equal(await stripe.sync(id), 0);
    assert.equal(db.generate(), 0);
    assert.equal(db.invoices().length, 1);
    assert.equal(db.invoices()[0].paid, '2028-01-10');
    assert.equal(db.invoices()[0].reconciliation, 'verified');
    charge.amount_refunded = 100;
    assert.equal(await stripe.sync(id), 0);
    assert.equal(db.invoices()[0].reconciliation, 'refunded');
    const { panel } = await import('./panel.mjs');
    assert.match(panel(db.accounts(), db.invoices()), /Estorno total ou parcial/);
    charge.disputed = true;
    await stripe.sync(id);
    assert.equal(db.invoices()[0].reconciliation, 'disputed');
    charge.customer = 'different';
    await stripe.sync(id);
    assert.equal(db.invoices()[0].reconciliation, 'review');
    assert.throws(() => db.stop(id));
    assert.throws(() => db.license(id, 'pc01', generateKeyPairSync('ed25519').privateKey));
    await assert.rejects(provider(db, client, true, 'https://example.org').sync(id));
  } finally {
    db.close();
  }
});

test('licença Stripe exige a confirmação mais recente da competência vigente', () => {
  const db = ledger(':memory:', '2028-01-10');
  try {
    const key = generateKeyPairSync('ed25519').privateKey;
    const account = db.stripeBegin('demo', 'premium', 9900, true);
    db.stripeCheckout('demo', account.attempt, 'cs_demo');
    const sync = (reconciliation) =>
      db.stripeSync(
        'demo',
        'cs_demo',
        'sub_demo',
        'active',
        reconciliation
          ? [
              {
                id: 'in_demo',
                due: '2028-01-10',
                until: '2028-02-10',
                paid: '2028-01-10',
                reconciliation,
              },
            ]
          : [],
      );
    const issue = () => db.license('demo', 'pc01', key);
    for (const state of ['refunded', 'review', 'disputed', null]) {
      sync('verified');
      assert.ok(issue().signature);
      sync(state);
      assert.throws(issue, /período atual pago/);
    }
  } finally {
    db.close();
  }
});
