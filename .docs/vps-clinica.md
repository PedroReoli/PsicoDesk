# Publicar a Clínica Multi-PC na sua VPS

Depois da publicação, a equipe entra em **`https://SEU_DOMINIO/clinic/`**. O desktop local continua disponível sem internet. O roteiro a seguir usa o Docker Compose e o Caddy da API existente. Os comandos de publicação rodam na VPS com acesso ao Docker.

## O que ter em mãos

| Item                      | Dados necessários                                                                                                                                                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| VPS Linux                 | Acesso SSH, usuário com acesso ao Docker e permissão de escrita em `/srv/healthly-api`. Ferramentas no host: Docker Compose v2, Bash, curl, flock, clientes PostgreSQL da mesma versão principal do servidor, age e rclone. |
| Domínio                   | Um subdomínio apontando para a VPS, e-mail para o certificado e portas TCP 80 e 443 disponíveis para o Caddy. Se já houver proxy nessas portas, integre o domínio ao proxy antes de subir o Compose.                         |
| PostgreSQL privado        | URL da API, credencial de migrations se for separada, e conexão de leitura para backup. Para o primeiro deploy, use um banco dedicado e vazio.                                                                               |
| Bucket S3 privado         | Região, nome do bucket, endpoint quando exigido e credencial com acesso ao bucket. A API atual usa essa configuração também para o serviço de sincronização.                                                                 |
| Cofre de backup           | Destinatário público age, destino rclone e credencial de backup. Guarde a chave da clínica e as credenciais no cofre.                                                                                                        |
| GitHub Container Registry | Referência completa da imagem por digest. Se o pacote exigir autenticação, autentique o Docker na VPS com uma credencial de leitura do GHCR.                                                                                 |

A publicação manual pela VPS usa o digest da imagem. Os ambientes e segredos SSH do GitHub são necessários apenas se você decidir disparar o deploy remoto pelo Actions.

## 1. Preparar a VPS

Clone o repositório na VPS e execute:

```sh
git clone https://github.com/PedroReoli/PsicoDesk.git Healthly
cd Healthly
bash apps/api/ops/scripts/deploy-clinica.sh preparar
cd /srv/healthly-api/ops
```

Em uma instalação nova, o script gera `CLINIC_DATA_KEY` e a grava em `.env.production`, com acesso exclusivo do operador. Guarde essa chave no cofre. Em um servidor existente, preserve a chave já usada pelo portal. Se o portal estiver sendo ativado pela primeira vez nessa instalação, gere uma chave de 32 bytes em hexadecimal no cofre e injete-a em `.env.production`.

Preencha os modelos instalados:

- **`.env.production`** — `API_DOMAIN`, `ACME_EMAIL`, `DATABASE_URL`, `JWT_SECRET`, `DEVICE_SECRET_PEPPER` e os campos `S3_*`. Use segredos distintos para JWT e dispositivos.
- **`.release.env`** — `SMOKE_BASE_URL=https://SEU_DOMINIO`, `DEPLOY_IMAGE_REPOSITORY=ghcr.io/pedroreoli/healthly-api` e a configuração de backup. Com papéis separados, configure `MIGRATION_DATABASE_URL` e `CLINIC_RUNTIME_ROLE`, usando o nome do usuário de `DATABASE_URL` da API. O migrador concede a esse papel as permissões das tabelas da Clínica Multi-PC. Os privilégios das tabelas existentes e da auditoria continuam no guia de operações.
- **`pg_service.conf`, `pgpass` e `rclone.conf`** — confira os caminhos em `.release.env`. São usados nas atualizações e nos ensaios de recuperação.

Mantenha `.env.production` e `.release.env` com modo `600`. A publicação usa a rotina existente de verificação de backup nas atualizações.

[Guia de operações e backup](operations.md)

## 2. Conferir e publicar

No [workflow Publicar imagem da API](https://github.com/PedroReoli/PsicoDesk/actions/workflows/release-api.yml), copie do resumo da execução aprovada a referência `ghcr.io/pedroreoli/healthly-api@sha256:…`. Use a referência completa nos comandos abaixo.

```sh
cd /srv/healthly-api/ops
./scripts/deploy-clinica.sh conferir 'COLE_O_DIGEST_COMPLETO'
./scripts/deploy-clinica.sh publicar --primeiro-deploy 'COLE_O_DIGEST_COMPLETO'
./scripts/deploy-clinica.sh status
```

Use `--primeiro-deploy` apenas quando o banco estiver vazio e ainda não houver instalação. Em atualizações, rode `publicar` sem essa opção. O script valida o digest e a configuração, executa as migrations e confirma HTTPS em `/ready` e `/clinic/`. Se uma atualização falhar na checagem, a rotina existente restaura a imagem anterior.

## 3. Criar a primeira clínica

```sh
./scripts/deploy-clinica.sh criar-clinica "Clínica Exemplo" "Nome do titular" titular
```

O resultado contém o código da clínica, o usuário e um código de ativação que vale por 24 horas. Envie os dados ao titular por um canal privado. O titular abre o portal, escolhe **Primeiro acesso**, define a senha e cria os cargos em **Equipe e cargos**.

Use uma clínica sintética para testar login, acesso em dois PCs, bloqueio de horários sobrepostos e uma restauração antes de cadastrar dados reais. Se já existe uma clínica no desktop, o guia de migração explica como copiar os dados para a base compartilhada.

[Guia de uso e migração](clinica-multipc.md)
