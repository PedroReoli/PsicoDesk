# Healthly para agentes de desenvolvimento

Leia primeiro [.agents/rules/RULES-ROUTER.json](.agents/rules/RULES-ROUTER.json) e [.agents/SKILLS-ROUTER.json](.agents/SKILLS-ROUTER.json). Carregue `default` uma vez e apenas as rotas relevantes. Os caminhos são relativos à raiz do repositório. O roteador de skills vazio indica que o projeto não fornece skills locais.

[Gestão, privacidade e limites do portal](.docs/gestao-e-privacidade.md)

## Inicialização

Trabalhe na raiz do monorepo com Node 24 e npm 11. Confira a branch, alterações locais e o destino antes de editar. Em um clone novo, execute o bloco abaixo. Em uma árvore em uso, lembre que `npm ci` recria as dependências.

```sh
git status --short --branch
node --version
npm --version
npm ci --include=dev
npm run doctor
npm run build:packages
```

O diagnóstico lista ferramentas opcionais. A execução do desktop offline dispensa a API. Para testar o portal com banco descartável em Docker, use `npm run ops -- local-init`, `npm run ops -- local-up` e `npm run ops -- local-status`. Confira as variáveis geradas no ambiente local sem registrar seus valores. `npm run ops -- local-down` preserva volumes.

## Onde alterar

| Tarefa | Caminho de entrada | Conferência |
| --- | --- | --- |
| Desktop React | `apps/desktop/src/features`, `design-system` e `shared/constants/navigation.ts` dentro de `apps/desktop/src` | `npm run dev:desktop:web` para a camada visual. Comandos nativos exigem Tauri ou simulações |
| Comando local | `apps/desktop/src-tauri/src/commands`, registro em `lib.rs`, persistência em `infrastructure` e contratos em `packages/contracts` | Autorize no Rust também. Teste acesso negado, leitura, escrita e troca de usuário |
| Portal multi-PC | `apps/api/clinic-web/app.js` e módulos adjacentes | Parte dos módulos também é importada pelo desktop. Atualize declarações `.d.ts` e teste os dois clientes |
| Atendimento | `apps/api/clinic-web/care.js` e `apps/api/src/clinic` | Confira a prévia, campos condicionais, persistência, adendos e compatibilidade com registros antigos |
| Endpoint | `apps/api/src/clinic/routes.ts`, `service.ts`, `schema.ts` e `apps/api/src/openapi` | Atualize exemplos, erros, autenticação e testes. Confira isolamento entre clínicas e eventos de auditoria |
| Banco | `apps/api/migrations` | Acrescente migration ordenada. Exercite banco vazio e atualização de versão anterior com dados sintéticos |
| Celular e sincronização | `apps/mobile`, `packages/sync-protocol`, `apps/api/src/routes` e `apps/desktop/src-tauri/src/sync` | Teste repetição, perda de rede, revogação e compatibilidade entre versões |
| Entrega | `scripts/ops.mjs`, `apps/api/ops/scripts`, `.github/workflows` | Verifique o ambiente alvo, digest, backup e recuperação |

O portal lê conteúdo clínico no servidor. O transporte de lotes cifrados em `/v1` tem outro contrato. Preserve a separação, o funcionamento local sem rede e as restrições por vínculo e autor. Use dados sintéticos em testes. Nunca grave dados de pacientes, fatores de autenticação ou chaves em logs, snapshots ou commits.

## Área pessoal e intercâmbio

Consulte [portal e integrações](.docs/portal-e-integracoes.md). A conta da pessoa atendida usa Bearer próprio e não recebe o cookie da equipe. Para mudanças em `apps/api/src/clinic/patient.ts`, execute os testes com PostgreSQL temporário e a verificação de layout. Exercite as decisões de acesso com usuários distintos. Use OpenSSL 3 e certificados efêmeros para as assinaturas. Valide alterações do XML no XSD do contrato. O comando de conferência RNDS é local. Nunca faça um envio de homologação como parte do CI.

## Operação comercial

O emissor de licenças fica em `scripts/commercial`. Consulte [o roteiro de operação](.docs/comercial.md). Use `node --test scripts/commercial/ledger.test.mjs` para conferir o emissor e o verificador do desktop. Nunca use a chave de produção em testes.

## Verificação e build

```sh
npm run typecheck
npm run lint
npm run ops -- check-catalog
npm test
npm run build
npm run openapi
npm exec --workspace @healthly/desktop -- playwright install --only-shell chromium
node scripts/check-layout.mjs
git diff --check
```

O lint da raiz cobre o desktop. A compilação da raiz gera pacotes, frontend em `apps/desktop/dist` e API em `apps/api/dist`. O OpenAPI é gerado em `artifacts/healthly.openapi.json`. Para iterar mais rápido use `npm test --workspace @healthly/api -- src/clinic` ou `npm run test:run --workspace @healthly/desktop`. Os testes de PostgreSQL rodam em cluster descartável com `bash apps/api/ops/tests/postgres-operations.sh`. Consulte os pré-requisitos no [CI](.github/workflows/ci.yml).

No Windows com Rust estável, Visual Studio C++, WebView2 e Strawberry Perl, execute os comandos abaixo. Para desenvolvimento use `npm run dev:desktop`.

```sh
cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml --check
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --lib --locked
npm run tauri -- build
```

Os instaladores ficam em `apps/desktop/src-tauri/target/release/bundle`. A distribuição assinada usa [release-desktop](.github/workflows/release-desktop.yml). Para o celular use `npm run dev:mobile` e [mobile-homologation](.github/workflows/mobile-homologation.yml). Um bundle JavaScript sozinho não comprova instalação nativa.

## Publicação e recuperação

Para distribuir o aplicativo Windows, consulte o [canal de atualizações assinadas](.docs/atualizacoes.md). Os segredos do atualizador são separados do certificado Windows e da chave comercial.

1. Confira o SHA e os resultados do CI. O push na main dispara testes. Para gerar a imagem use [release-api](.github/workflows/release-api.yml). Guarde a referência completa com digest SHA-256.
2. Identifique o host e o ambiente autorizados. Para o primeiro provisionamento siga o [guia Multi-PC](.docs/vps-clinica.md). Para atualização, execute no host configurado o bloco abaixo com a variável IMAGE definida para a referência completa.
3. Verifique o backup recuperável e o resultado do preflight antes de publicar. Reserve `--primeiro-deploy` para uma base comprovadamente vazia. Preserve a chave existente da clínica.
4. Confira readiness, portal, versão e alertas. Em caso de falha, registre o digest anterior, confira compatibilidade do schema e siga o [roteiro de reversão](.docs/operations.md). A reversão de imagem mantém as migrations aplicadas.

```sh
cd /srv/healthly-api/ops
./scripts/deploy-clinica.sh versoes
./scripts/deploy-clinica.sh seguranca
./scripts/deploy-clinica.sh conferir "${IMAGE:?Defina a imagem por digest}"
```

Após o aceite do preflight no ambiente autorizado, execute `./scripts/deploy-clinica.sh publicar "$IMAGE"` e `./scripts/deploy-clinica.sh status`. A alternativa remota está em [deploy-api](.github/workflows/deploy-api.yml). Mantenha segredos no cofre do operador.

## Ao entregar

Informe os commits, a mudança visível, os testes executados, eventuais falhas, migrations necessárias e o ambiente efetivamente alterado. Diferencie verificação automatizada, homologação com equipe clínica e implantação. Mantenha a [lista de pendências](.docs/meta-healthly.md) atualizada.
