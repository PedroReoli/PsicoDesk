import { strict as assert } from 'node:assert';
import Stripe from 'stripe';
import { ledger } from './ledger.mjs';
import { provider } from './stripe.mjs';

const secret = process.env.STRIPE_SECRET_KEY ?? '';
if (!/^[sr]k_test_/.test(secret)) throw new Error('O ensaio exige uma chave de teste da Stripe.');
const client = new Stripe(secret, { timeout: 15000, maxNetworkRetries: 1 });
const db = ledger(':memory:');
const api = provider(db, client, false, 'https://example.org/healthly-test');
try {
  const first = await api.checkout('exemplo', 'local', 9900);
  assert.ok(first.startsWith('https://checkout.stripe.com/'));
  assert.ok(first === (await api.checkout('exemplo', 'local', 9900)));
  console.log('Checkout de teste criado e reutilizado.');
} catch {
  console.error('Falha ao ensaiar Checkout. Confira o ambiente de teste e o acesso à Stripe.');
  process.exitCode = 1;
} finally {
  const id = db.stripeAccount('exemplo')?.checkout;
  if (id?.startsWith('cs_test_')) {
    try {
      const expired = await client.checkout.sessions.expire(id);
      assert.ok(expired.status === 'expired' && expired.livemode === false);
      console.log('Sessão de teste expirada.');
    } catch {
      console.error('Confira o encerramento da sessão no painel de teste.');
      process.exitCode = 1;
    }
  }
  db.close();
}
