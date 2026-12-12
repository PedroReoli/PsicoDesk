# Verificação da segurança e operação para IA

O [roteiro de verificação](verification-handoff.md) reúne os comandos e os critérios de aceite. Compare as afirmações com a revisão em análise e registre comandos, resultados e ambiente. Use dados sintéticos para homologação.

| Área               | Evidência a conferir                                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dependências       | `npm audit --omit=dev --audit-level=high` e job RustSec da CI. Registre severidades restantes e versões.                                                                                         |
| HTTP               | Verifique headers do Helmet, CORS no ambiente correto, OpenAPI só em desenvolvimento e rate limit por IP recebido do proxy confiável.                                                            |
| Logs               | Confirme que o Fastify omite a query string e que o Caddy remove o ticket WebSocket. Verifique os logs com marcadores sintéticos e confira o UUID da própria API.                                |
| Upload             | Confirme limite, nome, MIME declarado e extensão. O app assina a operação S3 com SSE-S3. Valide o upload real em staging. MIME declarado e SSE-S3 não demonstram cifra ponta a ponta do arquivo. |
| Banco e migrations | Confirme checksum das migrations e ensaie aplicação desde um banco vazio e atualização a partir das versões já distribuídas. A versão 0002 aceita apenas as duas variantes conhecidas.           |
| Deploy             | Verifique SSH e chave do host conforme a configuração de destino, referência imutável da imagem, backup restaurável antes da mudança, smoke HTTPS e retorno à versão anterior compatível.        |
| Backup             | Verifique arquivo cifrado em modo externo, checksum do artefato, cópia e conferência no cofre, retenção local após sucesso e restauração em ambiente isolado.                                    |
| Prontidão clínica  | Ensaie Windows instalado, recuperação de banco e documentos, aparelho físico e operação em staging. Colete evidência separada para sigilo e perfis clínicos.                                     |

[CI](../.github/workflows/ci.yml) · [Aplicação Fastify](../apps/api/src/app.ts) · [Caddy](../apps/api/ops/Caddyfile.example) · [Operações](operations.md)

## Evidência de 12 de dezembro de 2026

Tipagem, lint, build e 101 testes JavaScript passaram com Node 24. Os workflows e scripts passaram em actionlint e ShellCheck. A validação do Compose local e VPS passou em `config --quiet`. O socket Docker retornou acesso negado durante a verificação de execução.

A API compilada rodou contra PostgreSQL 17 e Silo nativos com dados sintéticos. O ensaio passou por instalação vazia, upgrade a partir da variante da migration 0002 que aceitava escopos mistos, sincronização, consulta de auditoria restrita, revogação, backup cifrado, rejeição de checksum divergente e recuperação de eventos em outro banco. A VPS de destino, o build Rust/Windows e a homologação móvel seguem como verificações de ambiente.

O script de snapshot também foi executado com objetos sintéticos em um remote local `rclone crypt`. O ensaio conferiu o conteúdo recuperado e o marcador `.verified` criado após a verificação.

## Evidência dos reforços de deploy e auditoria

- O ensaio nativo com PostgreSQL confirmou o banco correto, rejeitou outro banco no mesmo servidor antes de executar DDL e recusou continuar após encerrar a sessão de backup. O `pg_dump` do banco correto importou o snapshot. [Guarda no migrador](../apps/api/src/migrate.ts) · [Deploy](../apps/api/ops/scripts/deploy.sh)
- O ensaio nativo com PostgreSQL e Silo forçou uma falha de gravação de auditoria, recebeu HTTP 503 e confirmou que o lote não foi persistido. [Teste transacional](../apps/api/ops/scripts/check-sync.mjs)
- Com papéis PostgreSQL separados e cofre local de teste, a falha de envio preservou os registros. A execução bem-sucedida publicou e verificou o arquivo cifrado, removeu o evento antigo e preservou os eventos recentes. O verificador conferiu o checksum recuperado. [Papéis](../apps/api/ops/audit-roles.sql) · [Arquivo](../apps/api/ops/scripts/archive-audit.sh) · [Verificador](../apps/api/ops/scripts/verify-audit-archive.sh)
- Os testes de fluxo exercitam o bloqueio de um banco divergente, a perda de sessão e o retorno ao digest anterior em falha de readiness. [Teste de release](../apps/api/ops/tests/release-flow.sh)
- O monitor retornou falha diante de um evento operacional sintético, e o verificador recusou um arquivo alterado no cofre de teste. Os bundles do Expo foram gerados para Android e iOS. [Monitor](../apps/api/ops/scripts/monitor-audit.sh) · [CI](../.github/workflows/ci.yml)

## Homologação nos ambientes de destino

O workflow aceita staging e produção com parâmetros separados. Confirme a política de retenção do cofre e o recebimento dos alertas da VPS. Execute o workflow assinado com o certificado da clínica e confira o uso em um Windows de destino. Repita o pareamento e a confirmação de lotes em aparelho físico autorizado com dados sintéticos. [Ensaio do release](operations.md#ensaio-do-release) · [Prontidão](production-readiness.md)

O ensaio versionado de PostgreSQL executa o entrypoint do migrador de deploy e confere isolamento dos papéis, snapshot, arquivo cifrado, retenção e checksum. O job `postgres-operations` disponibiliza o ensaio sem Docker. [Script](../apps/api/ops/tests/postgres-operations.sh) · [CI](../.github/workflows/ci.yml)
