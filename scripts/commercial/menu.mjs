import { createInterface } from 'node:readline/promises';

export async function manage({ ask, display, execute }) {
  for (;;) {
    display();
    const action = (
      await ask(
        '1 Cadastrar   2 Gerar mensalidades   3 Registrar recebimento   4 Emitir licença\n5 Exportar painel   6 Histórico   7 Encerrar assinatura manual\n8 Stripe Checkout   9 Conciliar Stripe   0 Sair\nEscolha uma opção › ',
      )
    ).trim();
    if (action === '0' || !action) return;
    const input = async (label) => (await ask(label + ' › ')).trim();
    const confirm = async (label) =>
      (await input(label + ' (digite SIM para confirmar)')) === 'SIM';
    try {
      switch (action) {
        case '8':
        case '1': {
          const id = await input('Código do cliente');
          const plan = await input('Plano (local, clinica ou premium)');
          const price = await input('Mensalidade em reais (ex. 120,00)');
          if (!/^\d{1,7}([,.]\d{1,2})?$/.test(price)) throw new Error('Preço inválido.');
          const [whole, fraction = ''] = price.split(/[,.]/);
          const start = action === '8' ? '' : await input('Início em AAAA-MM-DD (Enter para hoje)');
          if (
            await confirm(
              (action === '8'
                ? 'Criar checkout Stripe ' +
                  (process.env.HEALTHLY_STRIPE_MODE === 'live' ? 'REAL' : 'de teste') +
                  ' para '
                : 'Cadastrar ') +
                id +
                ' no plano ' +
                plan +
                ' por R$ ' +
                price +
                ' mensais?',
            )
          )
            await execute(action === '8' ? 'stripe-checkout' : 'cadastrar', [
              id,
              plan,
              String(Number(whole) * 100 + Number(fraction.padEnd(2, '0'))),
              ...(start ? [start] : []),
            ]);
          break;
        }
        case '9':
          execute('stripe-status', []);
          await execute('stripe-sincronizar', [await input('Código do cliente Stripe')]);
          break;
        case '2':
          execute('gerar', []);
          break;
        case '3': {
          const id = await input('Código da fatura conferida');
          if (await confirm('Confirmar recebimento da fatura ' + id + '?'))
            execute('receber', [id]);
          break;
        }
        case '4':
          await execute('emitir', [
            await input('Cliente'),
            await input('Código da instalação'),
            await input('Novo arquivo JSON'),
          ]);
          break;
        case '5':
          execute('relatorio', [await input('Novo arquivo HTML')]);
          break;
        case '6':
          execute('historico', []);
          break;
        case '7': {
          const id = await input('Código do cliente');
          if (await confirm('Encerrar a geração futura de mensalidades de ' + id + '?'))
            execute('encerrar', [id]);
          break;
        }
        default:
          console.log('Escolha uma opção de 0 a 9.');
      }
    } catch (error) {
      if (error.code === 'ERR_USE_AFTER_CLOSE') return;
      console.error(error.message);
    }
  }
}

export async function interactive(execute) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    await manage({
      ask: (question) => rl.question(question),
      display: () => execute('painel', []),
      execute,
    });
  } finally {
    rl.close();
  }
}
