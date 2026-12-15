# Roteiro de verificação do Healthly

Use este roteiro ao revisar a próxima versão do aplicativo. Registre o commit em análise, as alterações locais, o sistema operacional e as versões das ferramentas. Para cada cenário, guarde o comando, o resultado observado e a referência ao código. Use clínicas, pacientes, contas, chaves e documentos sintéticos.

## Execução a partir de um checkout limpo

Com Node.js 24, npm 11 e o lockfile da revisão em análise, execute na raiz.

```sh
npm ci --include=dev
npm run doctor
npm run typecheck
npm run lint
npm test
npm run build
npm exec --workspace @healthly/mobile -- expo export --platform android --platform ios --output-dir /tmp/healthly-mobile-export
npm audit --include=dev --audit-level=high
git diff --check
```

No Windows, execute também `cargo fmt --check`, `cargo check --locked` e `cargo test --lib --locked` em `apps/desktop/src-tauri`. O Rust precisa compilar com SQLCipher e OpenSSL, conforme o job Windows na CI. Para a auditoria de dependências Rust, use `cargo audit --file apps/desktop/src-tauri/Cargo.lock` na raiz. [Gates da CI](../.github/workflows/ci.yml)

Na revisão de 12 de dezembro de 2026, as atualizações de dependências resolveram os alertas de vulnerabilidade emitidos por npm e RustSec. O RustSec ainda informou avisos de manutenção de `chrono` e `proc-macro-error` e de segurança de memória em `glib` no alvo Linux. O ensaio local também abriu um banco da versão anterior do SQLCipher e restaurou seu backup portátil, incluindo o documento cifrado. [RUSTSEC-2026-0543](https://rustsec.org/advisories/RUSTSEC-2026-0543) · [RUSTSEC-2024-0370](https://rustsec.org/advisories/RUSTSEC-2024-0370) · [RUSTSEC-2024-0429](https://rustsec.org/advisories/RUSTSEC-2024-0429)

## API, VPS e arquivo de auditoria

Após o build, use PostgreSQL 16 ou 17 com servidor e clientes no `PATH`, mais `age` e `rclone`. O ensaio cria um cluster descartável em socket Unix privado, roda como usuário comum e remove a estrutura temporária na saída.

```sh
export POSTGRES_SERVER_BIN="$(pg_config --bindir)"
export PATH="$POSTGRES_SERVER_BIN:$PATH"
apps/api/ops/tests/postgres-operations.sh
apps/api/ops/tests/release-flow.sh
```

| Cenário                    | Evidência esperada                                                                                                                                                                                                               |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ensaio PostgreSQL          | Snapshot aceito no banco de origem. Banco divergente e sessão encerrada bloqueiam o migrador. Roles rejeitam operações fora do escopo. Falha de cópia preserva eventos. Conferência recusa checksum divergente.                  |
| Fluxo do script de release | No ensaio com ferramentas simuladas, deploy bem-sucedido persiste o digest novo. Falha de readiness retorna ao digest anterior.                                                                                                  |
| Integração com contêineres | `apps/api/ops/scripts/check-container.sh` comprova migrations, API, PostgreSQL e bucket S3 compatível. Um erro de socket impede este ensaio.                                                                                     |
| Staging autorizado         | Registre o digest, o histórico do workflow, o smoke HTTPS, o retorno ao digest anterior e a recuperação de banco e objetos em alvo separado. Cronometre a recuperação e confirme a chegada de um alerta a um destino monitorado. |
| Auditoria HTTP             | Exercite os dois endpoints com auditor dedicado, identidade de sincronização, dispositivo revogado e duas clínicas. Force falha na gravação de auditoria com o fixture de integração e confira HTTP 503 e ausência da mutação.   |

[Ensaio PostgreSQL](../apps/api/ops/tests/postgres-operations.sh) · [Operações e rollback](operations.md) · [Contrato de auditoria](audit-validation.md)

## Desktop, backup e fila

| Cenário                        | Evidência esperada                                                                                                                                                                                                                                         |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auditoria local                | Owner e Admin acessam Configurações → Auditoria deste computador. Uma função sem permissão recebe erro ao invocar o comando diretamente. Confira filtro, página de 25 itens, cursor, ação de consulta e projeção sem metadados ou entidade afetada.        |
| Restauração portátil           | Em um perfil Windows de teste, exporte um backup com documento, restaure em outro perfil com chaves locais distintas e abra o documento. As sessões são encerradas e a sincronização fica parada até ser iniciada novamente.                               |
| Interrupção da restauração     | O teste Rust cria o registro de restauração pendente, troca os documentos e simula um banco de outra versão. Na recuperação, banco e documentos voltam ao mesmo estado. Repita em Windows com encerramento do processo após a troca e com volume realista. |
| Cópia interna                  | Crie duas cópias seguidas. Ambas têm IDs próprios e o leitor aceita IDs de versões anteriores. A cópia interna abrange o banco. Para restaurar documentos use a portátil.                                                                                  |
| Envio interrompido ou expirado | Confira recuperação de fila sem lote, reuso do envelope após resposta perdida e criação de um novo envelope após expiração. Uma edição durante o envio deve permanecer pendente. Um lote de outro pareamento deve ficar bloqueado.                         |
| Recebimentos e documentos      | Compare o horário inicial com o relógio local em `America/Sao_Paulo` e `UTC`. Confira que uma cobrança quitada chega com revisão maior. Verifique a exportação pelo ID de um documento fora dos 500 mais recentes e confira a permissão de acesso.         |
| Windows assinado               | Valide MSI e NSIS e a assinatura do executável instalado em um Windows de destino. Registre a revisão, as versões, o resultado da assinatura e o ensaio de reinstalação após backup.                                                                       |

[Comando de auditoria](../apps/desktop/src-tauri/src/commands/audit.rs) · [Restauração portátil](../apps/desktop/src-tauri/src/infrastructure/portable_backup.rs) · [Fila desktop](../apps/desktop/src-tauri/src/sync/repository.rs) · [Workflow Windows](../.github/workflows/release-desktop.yml)

## Mobile

Use uma build de desenvolvimento com os módulos nativos. O workflow manual produz um APK debug e uma build iOS para simulador. O APK precisa de Metro, e a instalação em iPhone físico requer build com assinatura e provisionamento compatíveis.

1. Pareie com uma clínica sintética e valide a sincronização com e sem rede.
2. Ative o bloqueio e teste autenticação bem-sucedida, cancelamento, segundo plano, retorno e reinício. Confirme que o seletor de aplicativos e a captura de tela ocultam dados conforme o comportamento da plataforma. Teste também o modo sem bloqueio.
3. Agende um lembrete, negue e conceda a permissão, altere o horário e desative. Confira texto genérico e horário no dispositivo.
4. Desprovisione com uma renovação ou sincronização em andamento. Confira que o pareamento antigo não volta. Simule limpeza parcial e confira que o app exige concluir a limpeza antes de aceitar novo pareamento.
5. Valide expiração e revogação do dispositivo com rede. Registre também o comportamento offline e o tempo permitido pela política clínica.

[Código de privacidade](../apps/mobile/src/privacy/) · [Ciclo do dispositivo](../apps/mobile/src/auth/deviceLifecycle.ts) · [Workflow mobile](../.github/workflows/mobile-homologation.yml)

## Evidência local de 12 de dezembro de 2026

- Com Node 24 e npm 11, passaram tipagem, lint, 108 testes JavaScript e os builds web e API. O Expo gerou os bundles Android e iOS. Em um diretório descartável, o prebuild Android confirmou o identificador do app, a permissão de biometria e o backup automático desabilitado. A introspecção do Expo confirmou o identificador e a descrição de Face ID do iOS.
- O ensaio Rust isolado compilou os módulos reais de banco, backup, autorização, criptografia e repositório de sincronização com SQLCipher no Linux e passou 31 testes. O executável Tauri com DPAPI e WebView2 segue para validação no Windows.
- O ensaio versionado passou com PostgreSQL 17, `age` e cofre local `rclone`. Passaram também o fluxo simulado de release, o ShellCheck dos scripts, a análise dos workflows e a leitura das configurações Compose. O socket Docker recusou acesso nesse host.

## Recorte de sincronização móvel

Em Configurações, vincule o celular a um usuário local ativo. O desktop aplica o papel desse usuário na mesma transação SQLite que seleciona os itens e prepara o lote, antes de cifrar e assinar. A migration 0005 desabilita pareamentos anteriores e descarta a caixa de saída que ainda não foi enviada. Uma configuração nova gera carga inicial a partir das tabelas locais, inclusive para registros que nunca entraram na fila.

| Papel local    | Entrega autorizada                                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner ou Admin | Identificação mínima, agenda, cobranças, recebimentos e metadados básicos de documentos.                                                                                        |
| Psicólogo      | Identificação mínima, prontuário e metadados de documentos de pacientes com vínculo clínico. Agendamentos também exigem que o profissional seja o responsável pelo atendimento. |
| Recepção       | Identificação mínima, agenda e metadados básicos de documentos.                                                                                                                 |
| Financeiro     | Cobranças e recebimentos com identificadores técnicos e valores.                                                                                                                |

A mudança do papel, do estado ativo ou dos vínculos clínicos bloqueia novos lotes. A [migração de revogação local](../apps/desktop/src-tauri/migrations/0011_sync_revocation.sql) desativa o pareamento do destinatário quando perde um vínculo clínico, fica inativo ou muda de papel. A mesma operação descarta o lote local pendente, devolve os itens em envio à fila e registra `sync.pairing.retired`. Reativar o usuário ou devolver o vínculo não reabilita o pareamento. Uma tentativa de utilizar o destino, a identidade pública ou o identificador de chave já retirados é rejeitada. O histórico dessas revogações acompanha o banco local. Uma restauração anterior à revogação pode reverter essa proteção local. Para reenviar após mudança de recorte, revogue o dispositivo anterior na API, limpe o aparelho e pareie nova identidade e chave. A revogação offline preserva o conteúdo já baixado até que o aparelho receba a revogação ou seja limpo. Os testes usam um vínculo permitido e outro ausente e conferem a omissão de contato e descrição financeira. [Projeção SQL](../apps/desktop/src-tauri/migrations/0005_sync_recipient.sql) · [Política do destinatário](../apps/desktop/src-tauri/src/sync/projection.rs)

## Critérios que ainda precisam de evidência no destino

- VPS de staging, recebimento de alertas, política de guarda do cofre e medição de recuperação.
- Artefatos assinados e instalados em Windows de destino, release nativo e teste físico de Android e iOS.
- Homologação do recorte móvel com o desktop instalado, aparelhos físicos, carga inicial e redução de acesso. O papel informado no celular controla a apresentação. O desktop aplica a autorização do conteúdo enviado.
- Operação clínica, transferência autorizada de vínculo, tempo de acesso offline e política de retenção exigem aceite da clínica. Use a matriz de papéis e dados sintéticos como entrada desse aceite. [Decisões em aberto](open-decisions.md)

Para a VPS, use o roteiro de bootstrap, preflight e publicação em staging. A verificação local usa um destino descartável e respostas simuladas de SSH e webhook. Registre a entrega em um canal real e os tempos de recuperação quando o ambiente estiver configurado. [Publicação na VPS](deploy-rapido.md)

Na revisão do recorte móvel passaram 108 testes JavaScript e 32 testes Rust no ensaio isolado com SQLCipher. Passaram também os testes de scripts de bootstrap, permissões, preflight SSH restrito, verificação de marcador de recuperação e resposta do webhook. O teste local usa credenciais e objetos sintéticos. O ensaio de Windows completo e os ambientes GitHub com VPS e assinatura ainda precisam de configuração e execução.
