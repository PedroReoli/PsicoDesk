import Stripe from 'stripe';

function requireValue(ok, message = 'Resposta Stripe incompatível com o contrato.') {
  if (!ok) throw new Error(message);
}
const date = (epoch) => new Date(epoch * 1000).toISOString().slice(0, 10);
export function provider(db, client, live, returnUrl) {
  function verifyCheckout(session, a) {
    requireValue(
      session.livemode === live &&
        session.mode === 'subscription' &&
        session.client_reference_id === a.attempt &&
        session.metadata?.healthly === a.attempt,
    );
  }
  async function checkout(id, plan, cents) {
    const target = new URL(returnUrl);
    requireValue(
      target.protocol === 'https:' &&
        !target.username &&
        !target.password &&
        !target.search &&
        !target.hash,
      'Configure STRIPE_RETURN_URL como URL HTTPS pública sem parâmetros.',
    );
    let a = db.stripeBegin(id, plan, cents, live);
    let session;
    if (a.checkout) {
      session = await client.checkout.sessions.retrieve(a.checkout);
      verifyCheckout(session, a);
      if (session.status === 'expired') {
        db.stripeRetry(id, a.checkout);
        a = db.stripeAccount(id);
        session = null;
      }
    }
    if (!session) {
      const metadata = { healthly: a.attempt, plan: a.plan };
      session = await client.checkout.sessions.create(
        {
          mode: 'subscription',
          client_reference_id: a.attempt,
          metadata,
          subscription_data: { metadata },
          success_url: target.href,
          cancel_url: target.href,
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: 'brl',
                unit_amount: a.cents,
                recurring: { interval: 'month' },
                product_data: { name: 'Healthly · ' + a.plan },
              },
            },
          ],
        },
        { idempotencyKey: 'healthly-' + a.attempt },
      );
      verifyCheckout(session, a);
      db.stripeCheckout(id, a.attempt, session.id);
    }
    requireValue(
      session.status === 'open' && session.url,
      'Checkout finalizado. Execute stripe-sincronizar.',
    );
    const url = new URL(session.url);
    requireValue(url.origin === 'https://checkout.stripe.com' && !url.username && !url.password);
    return url.href;
  }
  async function paymentState(invoice) {
    const result = await client.invoicePayments.list({
      invoice: invoice.id,
      status: 'paid',
      limit: 2,
    });
    const paid = result.data[0];
    if (
      result.has_more ||
      result.data.length !== 1 ||
      paid.invoice !== invoice.id ||
      paid.livemode !== live ||
      paid.status !== 'paid' ||
      paid.amount_paid !== invoice.amount_paid ||
      paid.currency !== 'brl' ||
      paid.payment?.type !== 'payment_intent' ||
      typeof paid.payment.payment_intent !== 'string'
    )
      return 'review';
    const intent = await client.paymentIntents.retrieve(paid.payment.payment_intent, {
      expand: ['latest_charge'],
    });
    const charge = intent.latest_charge;
    if (
      intent.id !== paid.payment.payment_intent ||
      intent.status !== 'succeeded' ||
      intent.customer !== invoice.customer ||
      intent.livemode !== live ||
      charge?.payment_intent !== intent.id ||
      charge.livemode !== live ||
      charge.customer !== invoice.customer ||
      charge.currency !== 'brl' ||
      charge.amount_captured !== invoice.amount_paid ||
      charge.paid !== true
    )
      return 'review';
    if (charge.disputed === true) return 'disputed';
    if (charge.amount_refunded > 0 || charge.refunded === true) return 'refunded';
    return charge.disputed === false && charge.amount_refunded === 0 && charge.refunded === false
      ? 'verified'
      : 'review';
  }
  async function sync(id) {
    const a = db.stripeAccount(id);
    requireValue(
      a?.checkout && a.live === Number(live),
      'Confira o checkout e o ambiente do contrato.',
    );
    const session = await client.checkout.sessions.retrieve(a.checkout);
    verifyCheckout(session, a);
    requireValue(
      session.status === 'complete' && typeof session.subscription === 'string',
      'Checkout ainda não concluído.',
    );
    const sub = await client.subscriptions.retrieve(session.subscription);
    requireValue(
      sub.id === session.subscription &&
        sub.livemode === live &&
        sub.customer === session.customer &&
        sub.metadata?.healthly === a.attempt &&
        sub.metadata.plan === a.plan,
    );
    const rows = [];
    for await (const invoice of client.invoices.list({
      subscription: sub.id,
      status: 'paid',
      limit: 100,
    })) {
      const line = invoice.lines?.data[0];
      requireValue(
        invoice.livemode === live &&
          invoice.customer === sub.customer &&
          invoice.parent?.subscription_details?.subscription === sub.id &&
          invoice.status === 'paid' &&
          invoice.currency === 'brl' &&
          invoice.amount_paid === a.cents &&
          invoice.amount_remaining === 0 &&
          invoice.status_transitions?.paid_at &&
          invoice.lines.data.length === 1 &&
          !invoice.lines.has_more &&
          line.amount === a.cents &&
          line.parent?.subscription_item_details?.proration === false &&
          ['subscription_create', 'subscription_cycle'].includes(invoice.billing_reason),
        'Fatura fora do padrão mensal. Concilie na Stripe antes de prosseguir.',
      );
      rows.push({
        id: invoice.id,
        reconciliation: await paymentState(invoice),
        due: date(line.period.start),
        until: date(line.period.end),
        paid: date(invoice.status_transitions.paid_at),
      });
    }
    return db.stripeSync(id, a.checkout, sub.id, sub.status, rows);
  }
  return { checkout, sync };
}

export async function stripeCommand(db, command, args) {
  const secret = process.env.STRIPE_SECRET_KEY ?? '';
  const live = process.env.HEALTHLY_STRIPE_MODE === 'live';
  requireValue(
    live ? /^[sr]k_live_/.test(secret) : /^[sr]k_test_/.test(secret),
    'Confira STRIPE_SECRET_KEY e HEALTHLY_STRIPE_MODE. O padrão é test.',
  );
  const api = provider(
    db,
    new Stripe(secret, { timeout: 15000, maxNetworkRetries: 2 }),
    live,
    process.env.STRIPE_RETURN_URL,
  );
  try {
    if (command === 'stripe-checkout' && args.length === 3)
      return console.log(await api.checkout(...args));
    if (command === 'stripe-sincronizar' && args.length === 1) {
      console.log('Novas faturas importadas', await api.sync(args[0]));
      const issues = db
        .invoices()
        .filter((i) => i.account === args[0] && i.reconciliation !== 'verified');
      if (issues.length)
        console.warn(
          'Confira na Stripe as faturas com estorno, disputa ou pagamento sem confirmação.',
          issues.length,
        );
      return;
    }
    throw new Error('Consulte a ajuda comercial.');
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError)
      throw new Error(
        'A Stripe recusou a operação ou está indisponível. Confira o painel do provedor.',
      );
    throw error;
  }
}
