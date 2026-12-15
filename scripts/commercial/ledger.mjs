import { DatabaseSync } from 'node:sqlite';
import { randomUUID, sign, verify } from 'node:crypto';

const plans = ['local', 'clinica', 'premium'];
function check(ok, message) {
  if (!ok) throw new Error(message);
}
function day(value) {
  check(
    /^20\d\d-\d\d-\d\d$/.test(value) &&
      !isNaN(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value,
    'Data inválida. Use AAAA-MM-DD.',
  );
  return value;
}
function identifier(id) {
  check(typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{2,63}$/.test(id), 'Identificador inválido.');
  return id;
}
// Cada vencimento usa o dia original, inclusive depois de fevereiro.
function month(start, index) {
  const first = new Date(start);
  const anchor = first.getUTCDate();
  first.setUTCDate(1);
  first.setUTCMonth(first.getUTCMonth() + index + 1);
  first.setUTCDate(0);
  first.setUTCDate(Math.min(anchor, first.getUTCDate()));
  return first.toISOString().slice(0, 10);
}
export function ledger(path, today = new Date().toISOString().slice(0, 10)) {
  day(today);
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, plan TEXT NOT NULL, cents INTEGER NOT NULL, start TEXT NOT NULL, stopped TEXT);
    CREATE TABLE IF NOT EXISTS invoices(id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), due TEXT NOT NULL, until_day TEXT NOT NULL, paid TEXT, UNIQUE(account,due));
    CREATE TABLE IF NOT EXISTS stripe_accounts(id TEXT PRIMARY KEY, plan TEXT NOT NULL,cents INTEGER NOT NULL,live INTEGER NOT NULL,attempt TEXT NOT NULL UNIQUE,checkout TEXT UNIQUE,subscription TEXT UNIQUE,status TEXT NOT NULL DEFAULT 'pending');
    CREATE TABLE IF NOT EXISTS stripe_checks(invoice TEXT PRIMARY KEY REFERENCES invoices(id),state TEXT NOT NULL CHECK(state IN ('verified','refunded','disputed','review')));
    CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP, operation TEXT NOT NULL, subject TEXT NOT NULL);`);
  function transaction(operation, subject, fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.prepare('INSERT INTO events(operation,subject) VALUES (?,?)').run(operation, subject);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function issueDue() {
    const insert = db.prepare(
      'INSERT INTO invoices(id,account,due,until_day) VALUES(?,?,?,?) ON CONFLICT(account,due) DO NOTHING',
    );
    let count = 0;
    for (const { id, start } of db
      .prepare(
        'SELECT * FROM accounts WHERE stopped IS NULL AND id NOT IN (SELECT id FROM stripe_accounts)',
      )
      .all()) {
      for (let i = 0; month(start, i) <= today; i++) {
        count += Number(insert.run(randomUUID(), id, month(start, i), month(start, i + 1)).changes);
      }
    }
    return count;
  }
  return {
    stripeAccount: (id) =>
      db.prepare('SELECT * FROM stripe_accounts WHERE id=?').get(identifier(id)),
    stripeAccounts: () =>
      db.prepare('SELECT id,plan,cents,live,status FROM stripe_accounts ORDER BY id').all(),
    stripeBegin(id, plan, cents, live) {
      identifier(id);
      check(
        plans.includes(plan) && /^[1-9]\d{0,7}$/.test(String(cents)),
        'Plano ou centavos inválidos.',
      );
      return transaction('stripe.begin', id, () => {
        const current = this.stripeAccount(id);
        if (current) {
          check(
            current.plan === plan &&
              current.cents === Number(cents) &&
              current.live === Number(live) &&
              !current.subscription,
            'Contrato já vinculado ou valores diferentes.',
          );
          return current;
        }
        check(
          !db.prepare('SELECT id FROM accounts WHERE id=?').get(id),
          'Use um novo código para o contrato Stripe.',
        );
        db.prepare('INSERT INTO stripe_accounts(id,plan,cents,live,attempt) VALUES(?,?,?,?,?)').run(
          id,
          plan,
          Number(cents),
          Number(live),
          randomUUID(),
        );
        return this.stripeAccount(id);
      });
    },
    stripeCheckout(id, attempt, checkout) {
      transaction('stripe.checkout', id, () => {
        check(
          db
            .prepare(
              'UPDATE stripe_accounts SET checkout=? WHERE id=? AND attempt=? AND (checkout IS NULL OR checkout=?)',
            )
            .run(checkout, id, attempt, checkout).changes === 1,
          'Checkout inconsistente.',
        );
      });
    },
    stripeRetry(id, checkout) {
      transaction('stripe.expired', id, () => {
        check(
          db
            .prepare(
              'UPDATE stripe_accounts SET checkout=NULL,attempt=? WHERE id=? AND checkout=? AND subscription IS NULL',
            )
            .run(randomUUID(), id, checkout).changes === 1,
          'Sessão já substituída.',
        );
      });
    },
    stripeSync(id, checkout, subscription, status, invoices) {
      return transaction('stripe.sync', id, () => {
        const a = this.stripeAccount(id);
        check(
          a && a.checkout === checkout && (!a.subscription || a.subscription === subscription),
          'Vínculo Stripe inválido.',
        );
        db.prepare('UPDATE stripe_accounts SET subscription=?,status=? WHERE id=?').run(
          subscription,
          status,
          id,
        );
        if (invoices.length) {
          const start = invoices.map((i) => day(i.due)).sort()[0];
          db.prepare(
            'INSERT INTO accounts(id,plan,cents,start) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET start=min(accounts.start,excluded.start)',
          ).run(id, a.plan, a.cents, start);
        }
        db.prepare(
          'DELETE FROM stripe_checks WHERE invoice IN (SELECT id FROM invoices WHERE account=?)',
        ).run(id);
        let count = 0;
        for (const row of invoices) {
          check(day(row.due) < day(row.until), 'Competência inválida.');
          count += Number(
            db
              .prepare(
                'INSERT INTO invoices(id,account,due,until_day,paid) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
              )
              .run(row.id, id, row.due, row.until, day(row.paid)).changes,
          );
          check(
            db
              .prepare('SELECT 1 FROM invoices WHERE id=? AND account=? AND due=? AND until_day=?')
              .get(row.id, id, row.due, row.until),
            'Fatura divergente.',
          );
          db.prepare('INSERT INTO stripe_checks(invoice,state) VALUES (?,?)').run(
            row.id,
            row.reconciliation,
          );
        }
        if (status === 'canceled' || status === 'incomplete_expired')
          db.prepare('UPDATE accounts SET stopped=coalesce(stopped,?) WHERE id=?').run(today, id);
        return count;
      });
    },
    create(id, plan, cents, start = today) {
      identifier(id);
      day(start);
      check(plans.includes(plan), 'Plano inválido.');
      check(/^[1-9]\d{0,8}$/.test(String(cents)), 'Use centavos inteiros positivos.');
      return transaction('create', id, () => {
        check(!this.stripeAccount(id), 'Código reservado para Stripe.');
        db.prepare('INSERT INTO accounts(id,plan,cents,start) VALUES(?,?,?,?)').run(
          id,
          plan,
          Number(cents),
          start,
        );
        return issueDue();
      });
    },
    generate: () => transaction('generate', today, issueDue),
    stop(id) {
      return transaction('stop', identifier(id), () => {
        check(!this.stripeAccount(id), 'Cancele na Stripe e sincronize o contrato.');
        issueDue();
        check(
          db.prepare('UPDATE accounts SET stopped=? WHERE id=? AND stopped IS NULL').run(today, id)
            .changes === 1,
          'Assinatura ausente ou já encerrada.',
        );
      });
    },
    pay(id) {
      return transaction('pay', identifier(id), () => {
        check(
          db.prepare('UPDATE invoices SET paid=? WHERE id=? AND paid IS NULL').run(today, id)
            .changes === 1,
          'Mensalidade ausente ou já recebida.',
        );
      });
    },
    accounts: () => db.prepare('SELECT * FROM accounts ORDER BY id').all(),
    history: () => db.prepare('SELECT * FROM events ORDER BY seq DESC').all(),
    invoices: () =>
      db
        .prepare(
          `SELECT i.*,a.plan,a.cents, CASE WHEN s.id IS NOT NULL THEN coalesce(c.state,'review') END AS reconciliation FROM invoices i JOIN accounts a ON a.id=i.account LEFT JOIN stripe_accounts s ON s.id=i.account LEFT JOIN stripe_checks c ON c.invoice=i.id ORDER BY due DESC, account`,
        )
        .all(),
    license(id, device, privateKey) {
      identifier(device);
      return transaction('issue', identifier(id), () => {
        const external = this.stripeAccount(id);
        check(
          !external || (external.live === 1 && external.status === 'active'),
          'Contrato Stripe de teste ou inativo.',
        );
        const row = db
          .prepare(
            `SELECT a.id,a.plan,i.due,i.until_day FROM accounts a JOIN invoices i ON i.account=a.id WHERE a.id=? AND i.paid IS NOT NULL AND i.due<=? AND i.until_day>? AND a.stopped IS NULL AND (NOT EXISTS (SELECT 1 FROM stripe_accounts WHERE id=a.id) OR EXISTS (SELECT 1 FROM stripe_checks WHERE invoice=i.id AND state='verified'))`,
          )
          .get(id, today, today);
        check(row, 'É preciso uma assinatura ativa com o período atual pago.');
        const payload = Buffer.from(
          JSON.stringify({ version: 1, product: 'Healthly', device, ...row }),
        );
        return {
          payload: payload.toString('base64url'),
          signature: sign(null, payload, privateKey).toString('base64url'),
        };
      });
    },
    close: () => db.close(),
  };
}
export function validateLicense(file, device, key, today = new Date().toISOString().slice(0, 10)) {
  const payload = Buffer.from(file.payload, 'base64url');
  check(
    verify(null, payload, key, Buffer.from(file.signature, 'base64url')),
    'Assinatura inválida.',
  );
  const data = JSON.parse(payload.toString());
  check(
    data.product === 'Healthly' &&
      data.version === 1 &&
      plans.includes(data.plan) &&
      data.device === identifier(device),
    'Produto ou instalação incorreta.',
  );
  check(day(data.due) <= day(today) && today < day(data.until_day), 'Licença fora da vigência.');
  return data;
}
