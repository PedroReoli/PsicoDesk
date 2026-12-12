# Operação do PsicoDesk

## Publicar a API na VPS

1. Execute o workflow **Publicar imagem da API** em `main`. Ele constrói e verifica a imagem com PostgreSQL, um bucket de teste e um fluxo cifrado. Use a referência `ghcr.io/...@sha256:...` exibida no resumo.
2. Na VPS Linux, instale Docker Compose, curl, flock, um cliente PostgreSQL da mesma versão principal do banco, age e rclone. Dê ao usuário de operação acesso ao Docker e mantenha PostgreSQL e o bucket privados. Use credenciais distintas para a API, para migrations e para leitura de backup.
3. Instale o conteúdo de `apps/api/ops` em `/srv/psicodesk-api/ops`. Copie os modelos para `compose.vps.yaml`, `Caddyfile`, `.env.production` e `.release.env`. Restrinja os arquivos com chaves ou credenciais ao usuário de operação. Configure o domínio, a rede do proxy, o HTTPS do S3 e o acesso do host ao GHCR.
4. Configure um serviço libpq no `pg_service.conf` e sua credencial no `pgpass`. O serviço `PGSERVICE` deve apontar para o mesmo banco usado em `DATABASE_URL` e, se separada, `MIGRATION_DATABASE_URL`. Use TLS com verificação de certificado nessa conexão. Configure os remotes rclone e o destinatário age. Guarde a chave privada age no cofre de recuperação.
5. Valide primeiro com `deploy-from-ci.sh --dry-run "$IMAGE"`. Para um banco novo, execute `FIRST_DEPLOY_EMPTY_DATABASE=1 deploy-from-ci.sh "$IMAGE"`; a migration confirma que esse banco está vazio. Para uma atualização, execute `deploy-from-ci.sh "$IMAGE"`. Use os caminhos dos scripts em `/srv/psicodesk-api/ops/scripts`.

O deploy serializa publicações, registra a imagem anterior, restaura um dump de ensaio em banco isolado antes da migration e verifica a cópia externa. Em seguida publica a API e testa `/ready` por HTTPS. Configure `SMOKE_DEVICE_FILE` e Node.js 24 no host para também testar autenticação e listagem de peers com uma clínica sintética.

Para acionar pela interface do GitHub, configure o ambiente `production` com as variáveis `DEPLOY_HOST` e `DEPLOY_USER` e os segredos `DEPLOY_SSH_KEY` e `DEPLOY_KNOWN_HOSTS`. Use uma chave de operação dedicada e a chave pública do host confirmada por canal independente. O workflow **Deploy da API na VPS** recebe o digest e chama o script que já está instalado no host.

Restrinja a chave de operação com `restrict,command="/srv/psicodesk-api/ops/scripts/deploy-from-ci.sh"` em `authorized_keys`. Configure `DEPLOY_IMAGE_REPOSITORY` na VPS. O script aceita somente a chamada esperada para esse repositório e valida o digest antes de acionar o Compose. Mantenha os scripts e a configuração sob controle administrativo.

### Rollback

Exporte as variáveis de `.release.env` pelo mesmo mecanismo usado no deploy e execute `rollback.sh` na VPS. Sem argumento, ele usa o digest anterior salvo. Também aceita uma referência explícita por digest. A troca preserva o schema vigente. Mantenha as migrations compatíveis com a versão anterior durante a janela de rollback. Para recuperar uma versão incompatível, restaure em ambiente separado e valide antes de trocar o tráfego.

## Backup e recuperação

| Dados                         | Cópia                                                                                              | Ensaio                                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| PostgreSQL da API             | `backup-offsite.sh` gera o dump, cifra com age e verifica o arquivo no destino rclone              | Baixe o artefato, configure `BACKUP_AGE_IDENTITY` e execute `verify-restore.sh caminho.dump.age` em host isolado |
| Objetos S3                    | Ative versionamento no bucket e use `backup-bucket.sh` com um remote rclone crypt em outro destino | Copie um snapshot para um bucket privado de teste e confira o conteúdo de objetos conhecidos                     |
| Segredos e configuração       | Cofre independente para credenciais, chaves, parâmetros de TLS e acesso aos backups                | Confira se a infraestrutura nova consegue ler um dump e os objetos sem depender da VPS original                  |
| Banco e documentos da clínica | Exportação portátil cifrada no desktop, em **Configurações → Recuperação e Backup**                | Importe em outro Windows com dados sintéticos e confira paciente, prontuário e abertura de documento             |

Os timers `psicodesk-backup@offsite.timer` e `psicodesk-backup@bucket.timer` agendam PostgreSQL e S3 diariamente. Instale os modelos em `ops/systemd` e ajuste usuário, diretórios e remotes. Execute os dois serviços manualmente antes de ativar os timers. Monitore falhas no journal e avise quando o cofre deixar de receber cópias no intervalo esperado. Dimensione a frequência pela perda de dados que a clínica pode tolerar e registre o tempo de recuperação observado.

Configure retenção e proteção contra exclusão no destino externo. Restrinja a credencial do job ao acesso necessário para enviar e conferir cópias. Defina também retenção para os dumps locais em `BACKUP_DIR`. A cópia S3 acompanha as alterações durante a execução. Se precisar recuperar banco e objetos no mesmo ponto lógico, suspenda escritas na janela da cópia ou documente como restaurar as versões dos objetos correspondentes ao dump.

No cofre S3, selecione uma cópia com o marcador `.verified` ao lado do diretório. O script publica o marcador depois de conferir os objetos no destino.

Os backups portáteis do Windows usam uma senha independente da máquina. Guarde a senha e o código de recuperação fora do computador. Trate o armazenamento, a guarda e a transferência conforme a política clínica e de privacidade aplicável.

## Dispositivo perdido e retenção da API

1. Execute `node dist/maintenance.js revoke-device <clinic-id> <device-id>` em um job da imagem da API com acesso ao PostgreSQL. Confirme que o dispositivo não obtém token nem reutiliza um token existente. Tickets são revalidados na conexão. Uma sessão WebSocket já aberta é renovada em até cinco minutos. Reinicie a API se precisar encerrá-la imediatamente.
2. Pause a sincronização, preservando o backup portátil e os dados locais pendentes dos dispositivos que continuam confiáveis. Gere uma nova chave AES e um novo identificador de chave, configure ambos nas pontas autorizadas e refaça o pareamento por canal seguro.
3. Reinscreva a substituição com nova identidade. Valide fingerprints, envio, importação e ACK com dados sintéticos antes de retomar. Revogar a credencial protege o acesso futuro. Trate como incidente os dados que já estavam disponíveis no dispositivo perdido.
4. Agende `node dist/maintenance.js expire-payloads` na imagem da API para descartar cargas vencidas do banco corrente. O comando preserva metadados para idempotência. A expiração das cópias antigas, do WAL e dos objetos S3 segue a política de retenção de cada armazenamento.

## Distribuição Windows

O workflow **Empacotar desktop Windows assinado** produz MSI e NSIS e verifica Authenticode nos dois artefatos. Configure `DESKTOP_SIGNING_PFX` com o PFX em base64 e `DESKTOP_SIGNING_PASSWORD` no ambiente `desktop-signing`. Confirme o piloto em um Windows de destino com dados sintéticos antes de distribuir.
