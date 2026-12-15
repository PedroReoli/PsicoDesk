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

Para conferir um arquivo fora do aplicativo use `npm run comercial -- validar CODIGO_DA_INSTALACAO ARQUIVO_JSON CAMINHO_PUBLIC_PEM` com a chave pública confiável. Para interromper a emissão futura use `npm run comercial -- encerrar demo-001`. O encerramento preserva os vencimentos já gerados e as licenças emitidas até o vencimento. A solução não implementa revogação remota, antifraude de hardware, débito automático, conciliação bancária ou emissão fiscal.

## Verificação

Execute `node --test scripts/commercial/ledger.test.mjs`. Os testes usam contas fictícias e chaves efêmeras. Não inicialize o cadastro do operador em CI. Confira também [a documentação de criptografia do Node](https://nodejs.org/docs/latest-v24.x/api/crypto.html) e [a API SQLite](https://nodejs.org/docs/latest-v24.x/api/sqlite.html).
