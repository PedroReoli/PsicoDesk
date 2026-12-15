# Operação do Healthly

## Menu de gestão

Execute `npm run ops` na raiz para abrir o menu. Os comandos `vps-*` atuam no host Linux atual e usam os scripts instalados em `/srv/healthly-api/ops`. Para outro diretório, defina `HEALTHLY_OPS_DIR` com caminho absoluto. Atualize os scripts com o instalador antes de usar os novos comandos. Não é necessário abrir uma conexão SSH pelo menu.

| Comando | Efeito |
| --- | --- |
| `npm run ops -- check-catalog` | Lista os totais por perfil e testa opções, campos obrigatórios e campos ocultos com dados fictícios. Não acessa o banco nem valida o conteúdo clínico |
| `npm run ops -- check-layout` | Compila o desktop e verifica acesso, prontuário, cargos, pesquisa e contraste |
| `npm run ops -- openapi` | Exporta o contrato HTTP sem consultar o banco |
| `npm run ops -- vps-security` | Confere arquivos locais de configuração da clínica, sem publicar ou imprimir valores |
| `npm run ops -- vps-versions` | Exibe as referências de imagem atual e anterior registradas no disco |
| `npm run ops -- vps-status` | Testa a prontidão da API e a página da clínica por HTTPS |
| `npm run ops -- vps-check -- "$IMAGE"` | Executa o ensaio de implantação da imagem por digest |
| `npm run ops -- vps-deploy -- "$IMAGE"` | Publica uma atualização e executa verificações do portal |

O CI executa a verificação de interface depois do build. Para repetir localmente, instale o Chromium do Playwright com `npm exec --workspace @healthly/desktop -- playwright install --only-shell chromium` ou aponte `CHROMIUM_PATH` para o executável disponível. O teste intercepta as requisições e usa apenas arquivos do projeto. Verifica acesso e ativação no portal, entrada, cadastro e recuperação no desktop em cinco larguras de 320 a 1440 pixels, além de sete pares de cores do desktop. O teste cobre transbordamento horizontal de controles e títulos com movimento reduzido. Com uma sessão simulada de Fisioterapia, abre o prontuário em cinco larguras e verifica que o envio de uma sessão impedida exclui o texto do procedimento oculto. Também registra uma evolução odontológica simulada com dentes permanentes e decíduos, verifica as cinco larguras e confere o conteúdo enviado. O ensaio abre o histórico por dente com um adendo em página separada e verifica a saída para as anotações restritas. Nos três perfis de Enfermagem, confere as larguras, a consulta com implementação programada e o envio de cuidado recusado sob supervisão. Em Farmácia, simula a mudança de divergências esclarecidas para pendências e verifica se a decisão anterior foi excluída do envio. Em Psicoterapia, verifica a prévia de uma sessão remota interrompida, a limpeza após edição e a omissão de informações ocultas. Em Nutrição, compara um par de medidas por ID e verifica o gráfico e a reavaliação com antropometria parcial em cinco larguras. Em Pesquisa, abre a agenda com permissão de leitura, confere os totais, o carregamento da página seguinte e o retorno à lista de protocolos. Em Equipe e cargos, simula a edição pelo titular e confere a prévia e o histórico sem gravar alterações.
No desktop, a simulação cobre uma conta com acesso de leitura à agenda e outra com leitura do prontuário. A segunda testa filtros de histórico, consulta de adendos, anotações restritas e pendências. Após selecionar um paciente, use **Buscar no histórico** ou **Ctrl + Shift + F** para focar o campo de busca da visão atual. O teste verifica o foco nas duas visões e a largura dos grupos de ações em 768, 1024 e 1440 pixels. Os demais fluxos autenticados e os aplicativos nativos ainda precisam de validação visual.

Use Node 24 para a conferência estática. Ela lê valores literais em `.env.production` e `.release.env` sem executar esses arquivos. Verifica permissões, chaves ausentes ou duplicadas, alguns casos de reutilização de segredo, formato da chave clínica e configuração de HTTPS. Expressões shell e segredos injetados dinamicamente podem exigir conferência manual. Um resultado positivo não valida conectividade, entropia das chaves, certificados, acesso ao cofre ou restauração. Nunca troque a chave de uma base existente para resolver um alerta sem planejar a migração dos dados.

Para instalação inicial use o [guia da clínica](vps-clinica.md). O atalho de atualização não recebe a opção de primeiro deploy. Os scripts de versão, status e implantação usam o arquivo shell de operação administrado pelo responsável da VPS. Proteja o diretório e confira a procedência dos scripts.

## Publicar a API na VPS

Use o [guia rápido de publicação](deploy-rapido.md) para preparar um host novo e repetir a atualização.

1. Execute o workflow **Publicar imagem da API** em `main`. Ele constrói e verifica a imagem com PostgreSQL, um bucket de teste e um fluxo cifrado. Use a referência `ghcr.io/...@sha256:...` exibida no resumo.
2. Na VPS Linux, instale Bash, Docker Compose, curl, flock, um cliente PostgreSQL da mesma versão principal do banco, age e rclone. Dê ao usuário de operação acesso ao Docker e mantenha PostgreSQL e o bucket privados. Use credenciais distintas para a API, para migrations e para leitura de backup.
3. Execute `bash apps/api/ops/scripts/bootstrap-vps.sh install` na raiz do checkout autorizado para preparar `/srv/healthly-api/ops`. Preencha `compose.vps.yaml`, `Caddyfile`, `.env.production` e `.release.env`. O instalador preserva os arquivos de configuração existentes. Configure o domínio, a rede do proxy, o HTTPS do S3 e o acesso do host ao GHCR.
4. Configure um serviço libpq no `pg_service.conf` e sua credencial no `pgpass`. O serviço `PGSERVICE` deve apontar para o mesmo banco usado em `DATABASE_URL` e, se separada, `MIGRATION_DATABASE_URL`. Use TLS com verificação de certificado nessa conexão. Configure os remotes rclone e o destinatário age. Guarde a chave privada age no cofre de recuperação.
5. Valide primeiro com `deploy-from-ci.sh --dry-run "$IMAGE"`. Para um banco novo, execute `FIRST_DEPLOY_EMPTY_DATABASE=1 deploy-from-ci.sh "$IMAGE"`; a migration confirma que esse banco está vazio. Para uma atualização, execute `deploy-from-ci.sh "$IMAGE"`. Use os caminhos dos scripts em `/srv/healthly-api/ops/scripts`.

Em atualizações, o deploy abre uma sessão PostgreSQL com `PGSERVICE` e exporta um snapshot. Um lock aleatório dessa sessão só é visível em conexões ao mesmo banco no mesmo servidor. O candidato confere esse lock com as conexões da API e de migration antes da cópia. O `pg_dump` importa o snapshot. Depois da restauração de ensaio e da confirmação no cofre, o migrador reconfirma o lock na mesma conexão que aplica o schema. Divergência ou perda da sessão interrompe a operação. O deploy exige uma imagem com `dist/deploy-migrate.js`, o entrypoint que comprova suporte ao guard. Use `rollback.sh` para retornar a uma imagem anterior compatível. A origem precisa ser o PostgreSQL primário com conexão de sessão, inclusive quando as credenciais de leitura e DDL são distintas.

O deploy registra o digest anterior, publica a API e testa `/ready` por HTTPS. Configure `SMOKE_DEVICE_FILE` e Node.js 24 no host para também testar autenticação e listagem de peers com uma clínica sintética.

Para acionar pela interface do GitHub, configure os ambientes `staging` e `production` com hosts e credenciais separados. Cada ambiente requer as variáveis `DEPLOY_HOST` e `DEPLOY_USER` e os segredos `DEPLOY_SSH_KEY` e `DEPLOY_KNOWN_HOSTS`. Use uma chave de operação dedicada e a chave pública do host confirmada por canal independente. O workflow **Deploy da API na VPS** recebe o ambiente e o digest e chama o script instalado no host escolhido. O padrão é `staging`. A opção `preflight_only` valida ferramentas, permissões e Compose sem trocar a imagem. O workflow de publicação também pode implantar em staging o digest que acabou de testar.

Restrinja a chave de operação com `restrict,command="/srv/healthly-api/ops/scripts/deploy-from-ci.sh"` em `authorized_keys`. Configure `DEPLOY_IMAGE_REPOSITORY` na VPS. O script aceita somente a chamada esperada para esse repositório e valida o digest antes de acionar o Compose. Mantenha os scripts e a configuração sob controle administrativo.

### Rollback

Exporte as variáveis de `.release.env` pelo mesmo mecanismo usado no deploy e execute `rollback.sh` na VPS. Sem argumento, ele usa o digest anterior salvo. Também aceita uma referência explícita por digest. A troca preserva o schema vigente. Mantenha as migrations compatíveis com a versão anterior durante a janela de rollback. Para recuperar uma versão incompatível, restaure em ambiente separado e valide antes de trocar o tráfego.

### Ensaio do release

1. Use a imagem e a configuração destinadas a staging com uma clínica sintética. Rode o deploy com seu banco correto e confira o digest em `.release-state/current-image` e o resultado de `/ready`.
2. Em staging, teste a divergência com um banco descartável como alvo de migration. O script deve falhar antes da cópia e manter o digest anterior em execução.
3. Para ensaiar o rollback, provoque uma falha do smoke test do candidato em staging. Confirme a volta ao digest anterior e o funcionamento com o schema vigente. Baixe o dump e seu checksum e rode `verify-restore.sh` em ambiente separado.
4. Registre digest, revisão, horário, resultado de cada etapa e tempos de backup e recuperação. O [teste de fluxo](../apps/api/ops/tests/release-flow.sh) simula o rollback e o [ensaio em contêineres](../apps/api/ops/scripts/check-container.sh) verifica o lock e o snapshot contra PostgreSQL.

## Backup e recuperação

| Dados                         | Cópia                                                                                              | Ensaio                                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| PostgreSQL da API             | `backup-offsite.sh` gera o dump, cifra com age e verifica o arquivo no destino rclone              | Baixe o artefato, configure `BACKUP_AGE_IDENTITY` e execute `verify-restore.sh caminho.dump.age` em host isolado |
| Objetos S3                    | Ative versionamento no bucket e use `backup-bucket.sh` com um remote rclone crypt em outro destino | Copie um snapshot para um bucket privado de teste e confira o conteúdo de objetos conhecidos                     |
| Segredos e configuração       | Cofre independente para credenciais, chaves, parâmetros de TLS e acesso aos backups                | Confira se a infraestrutura nova consegue ler um dump e os objetos sem depender da VPS original                  |
| Banco e documentos da clínica | Exportação portátil cifrada no desktop, em **Configurações → Recuperação e Backup**                | Importe em outro Windows com dados sintéticos e confira paciente, prontuário e abertura de documento             |

Os timers `healthly-backup@offsite.timer` e `healthly-backup@bucket.timer` agendam PostgreSQL e S3 diariamente. Instale os modelos em `ops/systemd` e ajuste usuário, diretórios e remotes. Execute os dois serviços manualmente antes de ativar os timers. Monitore falhas no journal e avise quando o cofre deixar de receber cópias no intervalo esperado. Dimensione a frequência pela perda de dados que a clínica pode tolerar e registre o tempo de recuperação observado.

Configure retenção e proteção contra exclusão no destino externo. Restrinja a credencial do job ao acesso necessário para enviar e conferir cópias. Defina também retenção para os dumps locais em `BACKUP_DIR`. A cópia S3 acompanha as alterações durante a execução. Se precisar recuperar banco e objetos no mesmo ponto lógico, suspenda escritas na janela da cópia ou documente como restaurar as versões dos objetos correspondentes ao dump.

Use `verify-recovery.sh` com o dump cifrado, seu checksum e um snapshot S3 verificado para medir a restauração em staging. Configure `OPS_ALERT_WEBHOOK_FILE` para os avisos de falha do systemd e confirme a entrega com `notify-ops.sh rehearsal`. [Comandos de recuperação e alerta](deploy-rapido.md#3-conferir-disponibilidade-recuperação-e-alertas)

No cofre S3, selecione uma cópia com o marcador `.verified` ao lado do diretório. O script publica o marcador depois de conferir os objetos no destino.

Os backups portáteis do Windows usam uma senha independente da máquina. Guarde a senha e o código de recuperação fora do computador. Trate o armazenamento, a guarda e a transferência conforme a política clínica e de privacidade aplicável.

## Dispositivo perdido e retenção da API

1. Execute `node dist/maintenance.js revoke-device <clinic-id> <device-id>` em um job da imagem da API com acesso ao PostgreSQL. Confirme que o dispositivo não obtém token nem reutiliza um token existente. Tickets são revalidados na conexão. Uma sessão WebSocket já aberta é renovada em até cinco minutos. Reinicie a API se precisar encerrá-la imediatamente.
2. Pause a sincronização, preservando o backup portátil e os dados locais pendentes dos dispositivos que continuam confiáveis. Gere uma nova chave AES e um novo identificador de chave, configure ambos nas pontas autorizadas e refaça o pareamento por canal seguro.
3. Reinscreva a substituição com nova identidade. Valide fingerprints, envio, importação e ACK com dados sintéticos antes de retomar. Revogar a credencial protege o acesso futuro. Trate como incidente os dados que já estavam disponíveis no dispositivo perdido.
4. Agende `node dist/maintenance.js expire-payloads` na imagem da API para descartar cargas vencidas do banco corrente. O comando preserva metadados para idempotência. A expiração das cópias antigas, do WAL e dos objetos S3 segue a política de retenção de cada armazenamento.

## Distribuição Windows

O workflow **Empacotar desktop Windows assinado** produz MSI e NSIS e verifica Authenticode nos dois artefatos. No runner Windows, o workflow ensaia instalação e remoção silenciosas e confere a assinatura do executável instalado por cada pacote. Configure `DESKTOP_SIGNING_PFX` com o PFX em base64 e `DESKTOP_SIGNING_PASSWORD` no ambiente `desktop-signing`. Confirme o piloto em um Windows de destino com dados sintéticos antes de distribuir.

## Operação da auditoria

Provisione um dispositivo de auditoria separado com o comando descrito no [guia de verificação](audit-validation.md). A partir da migration 0004, os dispositivos com escopos mistos passam a ter apenas os escopos operacionais. Os endpoints e o comportamento em falha estão no [contrato da API](api.md#auditoria).

O backup PostgreSQL externo publica um arquivo `.sha256` ao lado do artefato cifrado. Baixe ambos para verificar o backup. `BACKUP_RETENTION_DAYS` controla a retenção local de cópias cifradas e seus checksums depois da confirmação de uma nova cópia externa. O valor padrão é 30 dias. A retenção no cofre segue a política do armazenamento.

### Papéis PostgreSQL e guarda da trilha

Crie um papel de execução da API, um papel de arquivo e um proprietário de DDL distintos. A configuração abaixo opera sobre `audit_events`; mantenha os demais privilégios da aplicação conforme o [schema](database.md). Execute como o proprietário da tabela e use um serviço libpq sem senha na linha de comando.

```sh
psql -X -v ON_ERROR_STOP=1 -d "service=healthly-ddl" \
  -v runtime_role=healthly_runtime -v archive_role=healthly_audit_archive \
  -f /srv/healthly-api/ops/audit-roles.sql
```

A API recebe leitura e inserção na trilha. O arquivador recebe leitura e exclusão e precisa de permissão para tabela temporária. Mantenha a credencial de arquivo fora do contêiner da API. Guarde o material de decriptação no cofre de recuperação. Configure `AUDIT_PGSERVICE`, `AUDIT_ARCHIVE_REMOTE` e a janela `AUDIT_RETENTION_DAYS` em `.release.env`. Preserve sete dias no banco para o resumo da API.

O arquivador seleciona até `AUDIT_ARCHIVE_LIMIT` eventos por execução, exporta JSONL cifrado com age, confere o artefato no cofre e publica o checksum. A transação só remove os registros selecionados após essas etapas. Uma falha anterior deixa os registros no banco. Se houver interrupção depois da cópia, pode haver arquivos que contêm os mesmos IDs de evento. Use o ID de cada evento para reconciliar duplicatas.

No cofre de auditoria, configure versionamento e retenção protegida contra alteração ou exclusão pela credencial do job. `rclone --immutable` impede o próprio script de sobrescrever um objeto. Use a política de retenção do provedor para proteger a cópia de outros clientes. Dimensione o intervalo e o limite do job pela taxa de eventos e monitore o atraso da retenção.

### Verificação e alerta

Instale os timers de auditoria do diretório `ops/systemd`. Rode primeiro os serviços manualmente. `healthly-audit-archive.timer` arquiva os lotes, `healthly-audit-verify.timer` confere o último par de artefato e checksum publicado e `healthly-audit-monitor.timer` verifica os logs recentes da API. O verificador aceita também o nome de outro arquivo confirmado. Para a primeira execução do verificador, aguarde a existência de um arquivo elegível já publicado.

Configure o monitoramento da infraestrutura para alertar em falhas das três unidades e em falhas dos backups. O monitor local de auditoria publica no journal apenas a contagem de registros `audit record failed` e retorna código de falha quando encontra ocorrências. A janela padrão é de 15 minutos. O encaminhamento do alerta depende da infraestrutura da VPS.
