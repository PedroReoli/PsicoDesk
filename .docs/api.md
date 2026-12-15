# API Healthly

## Swagger e exportação local

Com Node 24, npm 11 e dependências instaladas, execute `npm run ops -- openapi` na raiz. O comando compila os pacotes, monta a aplicação em memória e grava `artifacts/healthly.openapi.json`. Inclui a clínica opcional e as operações HTTP de dispositivos mesmo sem banco ou credencial real. Importe o arquivo em um leitor OpenAPI 3.0.3. O gerador não escuta em uma porta.

Em desenvolvimento, abra `http://127.0.0.1:8787/documentation/` quando usar a porta padrão. A especificação fica em `/documentation/json`. O servidor registra as rotas da clínica quando a configuração do portal está ativa. A interface fica desativada em produção. A conexão WebSocket aparece nas orientações da operação de ticket. Arquivos de interface não são operações HTTP de negócio.

**Use um ambiente de teste.** O botão de execução do Swagger chama o servidor conectado. Para a clínica, faça login na mesma origem, mantenha o cookie e envie o cabeçalho de escrita indicado. Para dispositivos, use o JWT do dispositivo. A importação aceita um código próprio. Os exemplos são fictícios. Substitua identificadores pelas referências sintéticas existentes no seu ambiente. Em `entries/{module}`, os exemplos usam `patients`. Regras condicionais, vínculos, estado da sessão, datas e sequência de versões são conferidos pelo serviço. Veja o [manual do portal](api-clinica.md).

## Autenticação

As rotas privadas HTTP de dispositivos em `/v1` usam `Authorization: Bearer <JWT>`. Obtenha o JWT em `POST /v1/auth/token` com `clinicId`, `deviceId` e `deviceSecret`. O WebSocket usa um ticket curto de uso único no upgrade. `/health`, `/ready`, o provisionamento e a emissão de JWT têm entradas próprias. A documentação interativa fica disponível em desenvolvimento.

## Endpoints

### Swagger e exportação local

Com Node 24, npm 11 e dependências instaladas, execute `npm run ops -- openapi` na raiz. O comando compila os pacotes, monta a aplicação em memória e grava `artifacts/healthly.openapi.json`. Inclui a clínica opcional e as operações HTTP de dispositivos mesmo sem banco ou credencial real. Importe o arquivo em um leitor OpenAPI 3.0.3. O gerador não escuta em uma porta.

Em desenvolvimento, abra `http://127.0.0.1:8787/documentation/` quando usar a porta padrão. A especificação fica em `/documentation/json`. O servidor registra as rotas da clínica quando a configuração do portal está ativa. A interface fica desativada em produção. A conexão WebSocket aparece nas orientações da operação de ticket. Arquivos de interface não são operações HTTP de negócio.

**Use um ambiente de teste.** O botão de execução do Swagger chama o servidor conectado. Para a clínica, faça login na mesma origem, mantenha o cookie e envie o cabeçalho de escrita indicado. Para dispositivos, use o JWT do dispositivo. A importação aceita um código próprio. Os exemplos são fictícios. Substitua identificadores pelas referências sintéticas existentes no seu ambiente. Em `entries/{module}`, os exemplos usam `patients`. Regras condicionais, vínculos, estado da sessão, datas e sequência de versões são conferidos pelo serviço. Veja o [manual do portal](api-clinica.md).

## Autenticação

| Método | Path                   | Descrição                                 |
| ------ | ---------------------- | ----------------------------------------- |
| POST   | `/v1/devices/register` | Registra dispositivo com enrollment token |
| POST   | `/v1/auth/token`       | Emite JWT de 15 minutos                   |
| GET    | `/v1/devices/peers`    | Lista peers ativos da clínica             |

### Batches (canônico)

| Método | Path                      | Descrição                |
| ------ | ------------------------- | ------------------------ |
| POST   | `/v1/batches`             | Envia batch idempotente  |
| GET    | `/v1/batches`             | Lista batches por cursor |
| GET    | `/v1/batches/:id/payload` | Baixa payload cifrado    |
| POST   | `/v1/batches/:id/ack`     | Confirma aplicação       |
| DELETE | `/v1/batches/:id`         | Remove batch             |

### Sync (legado)

| Método | Path                     | Descrição        |
| ------ | ------------------------ | ---------------- |
| GET    | `/v1/sync/pull?cursor=0` | Pull de mudanças |
| POST   | `/v1/sync/push`          | Push de mudanças |

### Uploads

| Método | Path                  | Descrição                   |
| ------ | --------------------- | --------------------------- |
| POST   | `/v1/uploads/presign` | URL pré-assinada S3 (5 min) |

### Realtime

| Método | Path                      | Descrição                |
| ------ | ------------------------- | ------------------------ |
| POST   | `/v1/realtime/ticket`     | Ticket WebSocket efêmero |
| GET    | `/v1/realtime?ticket=...` | WebSocket para eventos   |

### Auditoria

| Método | Path                | Descrição                     | Rate Limit |
| ------ | ------------------- | ----------------------------- | ---------- |
| GET    | `/v1/audit/events`  | Lista eventos com cursor      | 30/min     |
| GET    | `/v1/audit/summary` | Contadores dos últimos 7 dias | 15/min     |

As consultas usam os dados da clínica vinculada ao JWT e exigem `audit:read`. `events` aceita `limit` de 1 a 100 (25 por padrão), `result` opcional e `before` com o `nextCursor` anterior. A resposta da lista inclui apenas `id`, `deviceId`, `action`, `result`, `requestId` e `createdAt`. O resumo retorna `since` e os contadores em `totals`. As duas consultas gravam o próprio acesso e retornam 503 se a trilha estiver indisponível. [Contrato de verificação](audit-validation.md)

### Saúde

| Método | Path      | Descrição                    |
| ------ | --------- | ---------------------------- |
| GET    | `/health` | Liveness                     |
| GET    | `/ready`  | Readiness (checa PostgreSQL) |

## Escopos

```
batches:read    - Listar e baixar batches
batches:write   - Enviar e confirmar batches
sync:read       - Pull de mudanças (legado)
sync:write      - Push de mudanças (legado)
uploads:write   - Gerar URLs de upload
realtime:connect- Conectar WebSocket
devices:read    - Listar peers
audit:read      - Consultar logs de auditoria
```

## Códigos de Erro

| Código                      | HTTP | Significado                |
| --------------------------- | ---- | -------------------------- |
| RATE_LIMITED                | 429  | Muitas requisições         |
| UNAUTHENTICATED             | 401  | Token inválido ou expirado |
| FORBIDDEN                   | 403  | Escopo insuficiente        |
| NOT_FOUND                   | 404  | Recurso não existe         |
| INVALID_INPUT / BAD_REQUEST | 400  | Dados inválidos            |
| DEPENDENCY_UNAVAILABLE      | 503  | Serviço indisponível       |

## Rate Limiting

- Global: 100 req/min por IP
- `/v1/auth/token`: 10 req/min
- `/v1/devices/register`: 5 req/min
- `/v1/realtime/ticket`: 20 req/min
- `/v1/audit/events`: 30 req/min
- `/v1/audit/summary`: 15 req/min

## CORS

Em produção, CORS é bloqueado. Em desenvolvimento, permite `localhost:1420`, `5173`, `3000`.

## Cache

Respostas de auditoria incluem `Cache-Control: no-store`. Outras rotas seguem padrão HTTP.
