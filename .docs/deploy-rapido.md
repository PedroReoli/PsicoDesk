# Publicar o PsicoDesk na VPS

A API e o mobile são opcionais. O desktop usa o banco local e funciona sem VPS. Este guia publica a API com Docker Compose, Caddy, PostgreSQL externo e armazenamento S3 privado. Comece em staging com dados sintéticos.

Para publicar o portal Multi-PC e criar a primeira clínica, use o [roteiro com deploy-clinica.sh](vps-clinica.md).

## 1. Preparar o host uma vez

Na VPS Linux, instale Docker Compose, Bash, curl, flock, os clientes PostgreSQL da mesma versão principal do servidor, age e rclone. Use um usuário operacional com acesso ao Docker. Após obter o checkout autorizado no host, execute na raiz do repositório.

```sh
bash apps/api/ops/scripts/bootstrap-vps.sh install /srv/psicodesk-api/ops
```

O comando prepara os scripts e cria os modelos que faltam. Pode ser repetido para instalar uma revisão nova dos scripts e preserva as configurações preenchidas. Mantenha as cópias de staging e produção em VPS separadas.

Preencha estes arquivos no diretório instalado. Use um cofre para os segredos e mantenha os arquivos privados com modo `600`.

| Arquivo                      | O que configurar                                                                                                                               |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `.env.production`            | Domínio apontando para a VPS, e-mail do ACME, conexão da API ao PostgreSQL privado, segredos distintos da API e credenciais do bucket privado. |
| `.release.env`               | URL HTTPS de readiness, repositório GHCR permitido, serviço libpq de backup, cofre rclone e destinatário público age.                          |
| `pg_service.conf` e `pgpass` | Conexão de leitura de backup ao mesmo banco primário usado pela API e pelo migrador.                                                           |
| `rclone.conf`                | Remotes de origem e cofre. O destino dos objetos usa rclone crypt.                                                                             |
| `ops-webhook.url`            | Webhook HTTPS opcional compatível com campo JSON `text`. Configure seu caminho em `OPS_ALERT_WEBHOOK_FILE`.                                    |

Se o GHCR exigir autenticação de leitura, autentique o Docker na VPS com uma credencial de escopo de leitura. Confirme que o DNS, as portas HTTPS e o acesso do host aos serviços privados funcionam. [Configuração completa](operations.md#publicar-a-api-na-vps)

## 2. Configurar GitHub e publicar

1. Crie os ambientes GitHub `staging` e `production`. Defina `DEPLOY_HOST` e `DEPLOY_USER` como variáveis e `DEPLOY_SSH_KEY` e `DEPLOY_KNOWN_HOSTS` como segredos de cada ambiente. Confirme a chave do host por canal independente. Use uma chave de operação dedicada com o comando restrito descrito no guia de operações.
2. Execute o workflow **Publicar imagem da API** em `main`. Ele ensaia a imagem e grava no resumo a referência imutável `ghcr.io/proprietario/psicodesk-api@sha256:…`. Guarde o digest.
3. No primeiro uso de um banco comprovadamente vazio, valide a configuração e inicie o deploy no host autorizado. Use a referência completa do resumo no lugar de `<digest>`.

```sh
cd /srv/psicodesk-api/ops
./scripts/deploy-from-ci.sh --dry-run '<digest>'
FIRST_DEPLOY_EMPTY_DATABASE=1 ./scripts/deploy-from-ci.sh '<digest>'
```

Para as **próximas versões**, marque `deploy_staging` no workflow de publicação para enviar ao staging o mesmo digest testado. Também é possível abrir **Deploy da API na VPS**, colar o digest e usar `preflight_only` para conferir a configuração sem trocar a imagem. O ambiente padrão é staging. Após o aceite, selecione produção e use o mesmo digest aprovado. [Workflow de publicação](../.github/workflows/release-api.yml) · [Workflow de deploy](../.github/workflows/deploy-api.yml)

## 3. Conferir disponibilidade, recuperação e alertas

Confirme o HTTP 200 de `https://seu-dominio/ready` e compare `.release-state/current-image` com o digest publicado. Nas atualizações, o deploy valida a origem do backup e a restauração antes da migration. Se falhar após trocar a imagem, consulte o log do retorno. Um rollback de imagem usa o schema atual.

Para habilitar a agenda de cópias e a auditoria, um administrador instala os units de `/srv/psicodesk-api/ops/systemd` em `/etc/systemd/system`, roda `systemctl daemon-reload` e ativa os timers conforme a política do ambiente. Os units de exemplo usam o usuário `psicodesk`. Se o usuário de execução for outro, ajuste os units antes de ativá-los. [Rotinas e retenção](operations.md#backup-e-recuperação)

Em staging, recupere do cofre um dump `.dump.age` com o arquivo `.sha256` ao lado. Configure a identidade age apenas no ambiente isolado de recuperação. Use um snapshot de objetos acompanhado do marcador `.verified` e com pelo menos um objeto sintético.

```sh
cd /srv/psicodesk-api/ops
set -a
. ./.release.env
set +a
./scripts/verify-recovery.sh /caminho/copia.dump.age 20261212T120000Z-exemplo
./scripts/notify-ops.sh rehearsal
```

Registre o tempo de recuperação do banco e dos objetos e confirme que a mensagem de ensaio chegou ao canal monitorado. O webhook recebe apenas o nome do evento operacional. Os units de backup e auditoria enviam alertas quando falham.

## Para uma IA operar este repositório

Leia primeiro este arquivo e o [guia de operações](operations.md). Use o host e o ambiente que o operador autorizou. Use staging durante os ensaios, registre o digest e aproveite o mesmo artefato na publicação aprovada. Se faltar configuração, informe o nome da variável, do arquivo ou do ambiente. Obtenha chaves e senhas pelo cofre do operador. Registre a URL de readiness, o digest, os tempos de restauração e a confirmação do alerta, sem copiar segredos para o relatório. [Critérios de aceitação](verification-handoff.md)
