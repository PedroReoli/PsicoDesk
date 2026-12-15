# Assinaturas de serviços do Healthly

O operador comercial usa Node 24 fora do ambiente dos pacientes. O cadastro fica em `~/.healthly-commercial` ou na pasta privada definida por `HEALTHLY_COMMERCIAL_DIR`. Use um volume protegido, fora do repositório, com acesso restrito à conta do operador. No Windows configure também as permissões da pasta. O SQLite e o PEM privado ficam em disco sem senha própria. Proteja e teste a recuperação da pasta inteira em cofre cifrado. Nunca envie `issuer.pem` ao cliente ou à máquina de build.

Use identificadores opacos de 3 a 64 caracteres com letras minúsculas, dígitos, hífen e sublinhado. Comece com letra ou número. Não use CPF, nomes de pessoas ou informações assistenciais. Os planos são identificadores comerciais. O operador define o preço em centavos e os serviços contratados. Nenhum plano bloqueia prontuários ou controla permissões clínicas.

## Primeiro uso do operador

```sh
npm run comercial -- iniciar
npm run comercial -- chave-publica
```

O primeiro comando cria o banco e um par Ed25519. A inicialização recusa substituir material existente. O segundo exibe apenas a chave pública SPKI em base64. Transfira esse valor ao ambiente de build em `VITE_HEALTHLY_ISSUER_SPKI`. No workflow de distribuição, use a variável de ambiente GitHub `HEALTHLY_ISSUER_SPKI` em `desktop-signing` para incluir a chave pública no instalador assinado. A etapa valida o formato Ed25519 antes do build. No Windows gere o instalador com `npm run tauri -- build`. Sem a variável, a edição local continua disponível e o cartão de assinatura fica oculto. A chave pública de produção deve permanecer estável nas atualizações.

## Rotina mensal

Execute `npm run comercial -- gerenciar` para abrir o painel interativo no terminal. O menu pede o preço em reais e confirma recebimentos e encerramentos com `SIM`. O modo de comandos abaixo usa centavos.

Exemplo fictício para uma assinatura de R$ 120,00 iniciada hoje. Os planos aceitos são `local`, `clinica` e `premium`.

```sh
npm run comercial -- cadastrar demo-001 clinica 12000
npm run comercial -- gerar
npm run comercial -- painel
```

O último parâmetro opcional do cadastro é a data inicial AAAA-MM-DD. Para gerar os vencimentos diariamente, agende `node scripts/commercial/cli.mjs gerar` na raiz, sob a mesma conta e configuração. A rotina recupera meses atrasados, considera o dia UTC e conserva o dia de origem após meses curtos. A repetição preserva as mensalidades existentes. A cobrança é um controle interno de valores a receber. O operador ainda precisa cobrar por outro canal e conciliar o pagamento antes da baixa.

Após conferir o comprovante, substitua os parâmetros abaixo. O código de instalação fica em **Configurações → Assinatura de serviços** na conta proprietária. Use caminhos privados fora do repositório. A emissão e o relatório exigem arquivos novos.

```sh
npm run comercial -- receber ID_DA_FATURA
npm run comercial -- emitir demo-001 CODIGO_DA_INSTALACAO /pasta-privada/licenca.json
npm run comercial -- relatorio /pasta-privada/resumo.html
npm run comercial -- historico
```

Repasse apenas o JSON de licença ao respectivo cliente. O titular seleciona o arquivo no mesmo cartão de Configurações. O app verifica a assinatura, o código e a vigência localmente. O código identifica o perfil de armazenamento do WebView e pode mudar se ele for apagado. A verificação offline depende do relógio local. O relatório HTML é uma fotografia dos dados comerciais, com clientes expansíveis e atrasos destacados. Gere outro arquivo após alterações.

Para conferir um arquivo fora do aplicativo use `npm run comercial -- validar CODIGO_DA_INSTALACAO ARQUIVO_JSON CAMINHO_PUBLIC_PEM` com a chave pública confiável. Para interromper a emissão futura use `npm run comercial -- encerrar demo-001`. O encerramento preserva os vencimentos já gerados e as licenças emitidas até o vencimento. No modo manual, não há revogação remota, antifraude de hardware, débito automático, conciliação bancária ou emissão fiscal.

## Verificação

Execute `node --test scripts/commercial/ledger.test.mjs`. Os testes usam contas fictícias e chaves efêmeras. Não inicialize o cadastro do operador em CI. Confira também [a documentação de criptografia do Node](https://nodejs.org/docs/latest-v24.x/api/crypto.html) e [a API SQLite](https://nodejs.org/docs/latest-v24.x/api/sqlite.html).

## Stripe Checkout e renovação automática

O emissor comercial usa o SDK oficial da Stripe instalado com `npm ci --include=dev`. Mantenha o emissor fora da API clínica. Configure `STRIPE_SECRET_KEY` pelo cofre do operador. O modo padrão é `test` e aceita somente chaves de teste. Use `STRIPE_RETURN_URL` com uma página HTTPS pública da sua empresa, sem parâmetros ou credenciais. O redirecionamento para essa página não comprova pagamento.

Use uma pasta privada separada para testes e inicialize o cadastro uma vez. Não misture uma assinatura manual com um contrato Stripe no mesmo identificador. O exemplo cria uma assinatura mensal de teste de R$ 99,00 com a opção 8 do menu ou pelo comando abaixo.

```sh
npm run comercial -- stripe-checkout demo-002 premium 9900
npm run comercial -- stripe-status
npm run comercial -- stripe-sincronizar demo-002
```

1. O comando apresenta o URL privado de pagamento ao operador. Não o publique em logs de automação. Cada nova tentativa recebe um identificador aleatório, sem nomes ou informações de pacientes. Enquanto a sessão estiver aberta, repetir a mesma solicitação recupera o link existente.
2. Use o [ambiente de testes da Stripe](https://docs.stripe.com/testing) para concluir a assinatura. A opção 9 sincroniza o cliente selecionado. A integração consulta a sessão e a assinatura e percorre as faturas pagas. Repetir a conciliação preserva os recebimentos importados. A geração manual de mensalidades ignora esses contratos.
3. A Stripe administra as cobranças recorrentes. O operador pode agendar `node scripts/commercial/cli.mjs stripe-sincronizar CODIGO` para cada contrato concluído. Cancele assinaturas no painel da Stripe e sincronize novamente. O Healthly não cria um endpoint público de webhook. Uma licença offline já entregue continua vigente até a data informada no arquivo.
4. O modo de testes não permite emitir licenças comerciais. Para a operação real, após homologação, configure outra pasta, `HEALTHLY_STRIPE_MODE=live`, uma chave do ambiente correspondente e a página de retorno definitiva. A emissão consulta novamente o provedor e exige assinatura ativa e período pago.

O fluxo cobre uma mensalidade em reais, com quantidade um, sem rateio ou desconto. Divergências exigem revisão. A cada sincronização, o emissor consulta os [pagamentos de cada fatura](https://docs.stripe.com/api/invoice-payment/list) e a [cobrança associada](https://docs.stripe.com/api/charges/object) ao PaymentIntent. Reserve acesso de leitura a esses recursos para o operador. A emissão exige uma única transação confirmada para a competência vigente e o mesmo cliente, moeda, ambiente e valor. O relatório sinaliza estornos totais ou parciais, disputas e casos que precisam de revisão. Faturas antigas ficam sujeitas a conferência até a primeira sincronização após a atualização. Um erro de comunicação interrompe a emissão. O registro do pagamento original é preservado para conferência.

Essas checagens usam simulações nos testes. Homologue o fluxo completo antes de ativar a operação real. Confira estornos e disputas no provedor. O emissor não inicia devoluções, não contesta disputas e não apura receita líquida. Notas fiscais e alterações de preço precisam de acompanhamento separado. A visão financeira local dos contratos Stripe importa pagamentos confirmados. Consulte as pendências e tentativas de cobrança no painel Stripe. Consulte [assinaturas no Checkout](https://docs.stripe.com/billing/subscriptions/checkout) e [consulta de faturas](https://docs.stripe.com/api/invoices/list).

Com acesso autorizado ao ambiente de teste e uma chave de teste em `STRIPE_SECRET_KEY`, execute `node scripts/commercial/check-stripe.mjs`. O ensaio usa um cadastro em memória, cria uma sessão fictícia na Stripe, confere o reuso do link e solicita a expiração sem abrir a página de pagamento. O comando recusa chaves de produção. Não o execute no CI de pull requests.
