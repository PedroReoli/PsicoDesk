# Diagnóstico de operação

Use o ambiente de staging e dados sintéticos para repetir falhas. Em produção, use os horários, o digest e o identificador de requisição para correlacionar eventos. Preserve dumps, estados de release e logs existentes durante a investigação. [Guia de operações](operations.md)

## A API não fica pronta

- **`/health` responde e `/ready` falha.** Confirme o acesso do contêiner ao PostgreSQL, o banco selecionado e as migrations aplicadas. O healthcheck do Compose consulta `/ready`. Consulte os logs da API e do job de migration. Em produção, preserve a ordem de backup, ensaio de recuperação e migration documentada. [Readiness](../apps/api/src/repositories/postgres/health-repository.ts) · [Deploy](../apps/api/ops/scripts/deploy.sh)
- **O migrador acusa checksum divergente.** Compare o digest da imagem e a origem da migration com a tabela `schema_migrations`. A partir da migration 0004, o migrador reconhece as duas variantes conhecidas da 0002. Qualquer outra divergência interrompe a operação. Preserve os checksums até identificar a versão que gravou o schema. [Migrador](../apps/api/src/migrate.ts)
- **O Docker retorna acesso negado.** Execute `docker info` no mesmo contexto usado pela automação. Em Linux ou WSL, confirme se o daemon está acessível ao usuário de operação. `docker compose config --quiet` valida a configuração mesmo quando o socket está indisponível. [Doctor](../scripts/ops.mjs)

## O HTTPS ou a publicação falham

- **Deploy rejeita a imagem.** Confirme que a referência tem `@sha256:` seguido de 64 caracteres e que o usuário da VPS tem acesso ao pacote GHCR. Via SSH, o nome deve corresponder a `DEPLOY_IMAGE_REPOSITORY`. [Script de entrada](../apps/api/ops/scripts/deploy-from-ci.sh)
- **A origem do backup não foi confirmada.** Confira se `PGSERVICE`, `DATABASE_URL` e `MIGRATION_DATABASE_URL` apontam para o mesmo banco no servidor primário, mesmo com nomes DNS e credenciais diferentes. A sessão de backup deve permanecer aberta até a confirmação do migrador. Um pool em modo transacional, troca de primário ou timeout que feche a sessão pode interromper o deploy. [Deploy](../apps/api/ops/scripts/deploy.sh) · [Migrador](../apps/api/src/migrate.ts)
- **A API inicia e o smoke HTTPS falha.** Compare o domínio configurado com o DNS público, os logs do Caddy e o certificado. Teste a resposta exata de `/ready`. Se houver candidato anterior, verifique o resultado do rollback e compare o digest em execução com `.release-state/current-image`. O banco continua no schema mais recente aplicado. [Compose da VPS](../apps/api/ops/compose.vps.example.yaml) · [Rollback](../apps/api/ops/scripts/rollback.sh)
- **Vários clientes recebem 429 juntos.** Confira se o endereço estático do Caddy corresponde a `TRUSTED_PROXY`. O Fastify agrupa as requisições por IP e processa o IP encaminhado apenas do proxy configurado. [Configuração Fastify](../apps/api/src/app.ts)

## A auditoria retorna 401, 403 ou 503

- **401.** Confira validade do JWT e status da identidade. A revogação afeta as próximas requisições autenticadas.
- **403.** Confirme que a consulta usa identidade dedicada com `audit:read`. Credenciais comuns de sincronização recebem seus próprios escopos.
- **503.** Correlacione o identificador da resposta com `audit record failed` nos logs. Confira o PostgreSQL, a migration 0003 e as permissões de leitura e inserção em `audit_events`. A API exige um registro de auditoria antes de devolver eventos ou totais. [Auditoria](api.md#auditoria) · [Verificação para IA](audit-validation.md)

- **O serviço de monitor retorna falha.** Confira `journalctl -u psicodesk-audit-monitor.service` e correlacione o período com os logs da API. Para falhas no arquivo ou no checksum, confira o acesso ao cofre e as unidades `psicodesk-audit-archive.service` e `psicodesk-audit-verify.service`. [Operação da auditoria](operations.md#operação-da-auditoria)

## O backup ou a recuperação falham

- **`pg_dump` ou o relógio de prontidão falha.** Verifique espaço livre, credencial libpq, acesso ao Docker e versão principal do PostgreSQL. O ensaio usa `BACKUP_POSTGRES_IMAGE`. Confirme que `PGSERVICE` e o deploy apontam para o mesmo banco esperado. [Backup PostgreSQL](../apps/api/ops/scripts/backup-postgres.sh) · [Ensaio de restauração](../apps/api/ops/scripts/verify-restore.sh)
- **Checksum divergente.** Baixe novamente o dump e o arquivo `.sha256` correspondente. O checksum se refere ao artefato publicado, inclusive quando está cifrado. Para abrir um `.age`, use a chave de recuperação definida em `BACKUP_AGE_IDENTITY`. [Verificador](../apps/api/ops/scripts/verify-restore.sh)
- **A cópia S3 está incompleta.** Verifique o job e o remote rclone crypt no destino externo. Para recuperar, selecione o snapshot acompanhado do marcador `.verified` e copie para um bucket privado de teste. [Snapshot S3](../apps/api/ops/scripts/backup-bucket.sh)
- **Os timers deixaram de publicar.** Consulte `systemctl list-timers 'psicodesk-backup@*'` e o journal das unidades `psicodesk-backup@offsite.service` e `psicodesk-backup@bucket.service`. Confira a última cópia confirmada no cofre e compare com o intervalo de recuperação acordado. [Unidades systemd](../apps/api/ops/systemd/)
