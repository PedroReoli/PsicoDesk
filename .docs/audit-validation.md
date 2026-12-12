# Documento de Validação — Sistema de Auditoria PsicoDesk

Este documento serve para uma IA verificar se a implementação do sistema de auditoria está correta e completa.

## Objetivo

Sistema de auditoria seguro com múltiplos endpoints para rastrear todas as requisições HTTP da API, com capacidade de filtrar por resultado (sucesso/negado/falha) e ver resumo dos últimos 7 dias.

---

## 1. Banco de Dados

### Migration `0003_audit_queries.sql`

Deve existir uma migration com:
```sql
ALTER TABLE audit_events ADD COLUMN request_id uuid;
CREATE INDEX audit_events_clinic_cursor_idx ON audit_events(clinic_id, id DESC);
CREATE INDEX audit_events_clinic_result_cursor_idx ON audit_events(clinic_id, result, id DESC);
```

A tabela `audit_events` já existe na migration `0001_initial.sql` com as colunas:
- `id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY`
- `clinic_id uuid NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT`
- `device_id uuid` (nullable, FK para devices com ON DELETE SET NULL)
- `action text NOT NULL`
- `resource_type text NOT NULL`
- `resource_id text`
- `result text NOT NULL CHECK (result IN ('success','denied','failure'))`
- `metadata jsonb NOT NULL DEFAULT '{}'::jsonb`
- `created_at timestamptz NOT NULL DEFAULT now()`

**Validação:** A coluna `request_id` foi adicionada? Os índices foram criados?

---

## 2. Repository

Arquivo: `apps/api/src/repositories/postgres/audit-repository.ts`

Deve implementar a interface `AuditRepository` com:

### Método `record(event: AuditRequest)`
- Insere em `audit_events` com `resource_type = 'http_request'`
- Mapeia `status` para `result`: `< 400` → 'success', `< 500` → 'denied', else → 'failure'
- Inclui `request_id` e status no metadata

### Método `list(clinicId: string, query: AuditQuery)`
- Filtra por `clinic_id`
- Suporta cursor-based pagination com `before` (bigint)
- Filtra opcionalmente por `result`
- Ordena por `id DESC`
- Retorna no máximo `limit + 1` linhas para detecção de `hasMore`
- Retorna `id::text` como `id`

### Método `summarize(clinicId: string, since: Date)`
- Conta eventos agrupados por `result` desde `since`
- Retorna objeto com `success`, `denied`, `failure` (inicializa com 0)

**Validação:** Todos os 3 métodos existem? A interface `AuditRepository` está exportada?

---

## 3. Plugin de Auditoria

Arquivo: `apps/api/src/plugins/audit.ts`

Deve existir um plugin Fastify que:
- Usa `fp()` (fastify-plugin) para não encapsular decorators
- Registra um hook `onResponse`
- Lê `request.routeOptions.config.auditAction`
- Se `auditAction` existir, registra no `auditRepository`:
  - `principal.clinicId` (ou 'unknown' se ausente)
  - `principal.deviceId` (ou 'unknown' se ausente)
  - `action` = valor de `auditAction`
  - `requestId` = `request.id`
  - `status` = `reply.statusCode`
  - `result` derivado do status code

**Validação:** O plugin existe? Usa `fastify-plugin`? Hook `onResponse` está presente?

---

## 4. Rotas de Auditoria

Arquivo: `apps/api/src/routes/audit.ts`

Deve exportar função `auditRoutes(repository: AuditRepository): FastifyPluginAsync`

### Hook de autenticação
- `cache-control: no-store` no `onRequest`
- `app.authenticate` no `preValidation`
- Verifica `principal.scopes.includes('audit:read')` → throw `errors.forbidden()` se não tiver

### Endpoints

#### GET /v1/audit/events
- `config.auditAction: 'audit.events_read'`
- Rate limit: 30 req/min
- Query params validados por Zod:
  - `before`: string regex `^[1-9]\d{0,18}$`, bigint <= MAX_SAFE_INTEGER, opcional
  - `result`: enum ['success', 'denied', 'failure'], opcional
  - `limit`: coerced number, int, min 1, max 100, default 25
- Retorna: `{ items, nextCursor }`
- `nextCursor` é o `id` do último item se houver mais páginas, senão null

#### GET /v1/audit/summary
- `config.auditAction: 'audit.summary_read'`
- Rate limit: 15 req/min
- Retorna: `{ since: Date, totals: { success, denied, failure } }`
- `since` = agora - 7 dias

**Validação:** Ambos endpoints existem? Rate limits corretos? Schema Zod correto?

---

## 5. Wiring no App

Arquivo: `apps/api/src/app.ts`

### Imports
- `import type { AuditRepository } from './repositories/postgres/audit-repository.js'`
- `import { auditRoutes } from './routes/audit.js'`
- `import { auditPlugin } from './plugins/audit.js'`

### AppDependencies
- `auditRepository?: AuditRepository` (opcional)

### buildApp()
- Registra `auditPlugin` condicionalmente (se `dependencies.auditRepository` existir)
- Registra `auditRoutes` condicionalmente (se `dependencies.auditRepository` existir)

**Validação:** Plugin e rotas registradas condicionalmente? Dependência opcional?

---

## 6. Wiring no Server

Arquivo: `apps/api/src/server.ts`

### Imports
- `import { PostgresAuditRepository } from './repositories/postgres/audit-repository.js'`

### buildApp() call
- `auditRepository: new PostgresAuditRepository(database)` está presente

**Validação:** PostgresAuditRepository é instanciado e passado?

---

## 7. Escopo de Auditoria

Arquivo: `apps/api/src/domain/types.ts`

### Type `Scope`
Deve incluir `'audit:read'` na union:
```
export type Scope =
  | 'batches:read'
  | 'batches:write'
  | 'sync:read'
  | 'sync:write'
  | 'uploads:write'
  | 'realtime:connect'
  | 'devices:read'
  | 'audit:read';
```

### Interface `Principal`
- `scopes: string[]` (não readonly)

### Interface `DeviceIdentity`
- `scopes: string[]` (não readonly)

### Interface `DeviceEnrollment`
- `scopes: string[]` (não readonly)

**Validação:** O tipo Scope inclui audit:read? Interfaces usam string[]?

---

## 8. Sync Protocol

Arquivo: `packages/sync-protocol/src/schemas.ts`

### deviceScopeSchema
Deve incluir `'audit:read'`:
```ts
export const deviceScopeSchema = z.enum([
  'batches:read', 'batches:write', 'sync:read', 'sync:write',
  'uploads:write', 'realtime:connect', 'devices:read', 'audit:read',
]);
```

**Validação:** audit:read está no enum?

---

## 9. Migration de Scopes

Arquivo: `apps/api/migrations/0002_device_enrollment_and_batch_cursor.sql`

### CHECK constraint
Deve incluir `'audit:read'`:
```sql
CHECK (scopes <@ ARRAY[
  'batches:read', 'batches:write', 'sync:read', 'sync:write',
  'uploads:write', 'realtime:connect', 'devices:read', 'audit:read'
]::text[])
```

**Validação:** audit:read está na constraint?

---

## 10. Contratos

Arquivo: `apps/api/src/repositories/contracts.ts`

### DeviceRegistrationRepository
```ts
consumeEnrollmentAndCreateDevice(input: {...}): Promise<{ scopes: string[] } | null>
```

**Validação:** Retorna `string[]` (não readonly, não DeviceScope[])?

---

## 11. Repositório de Device Registration

Arquivo: `apps/api/src/repositories/postgres/device-registration-repository.ts`

- Não importa mais `Scope` de `../../domain/types.js`
- Método retorna `Promise<{ scopes: string[] } | null>`
- Query usa `scopes: string[]` no tipo genérico

**Validação:** Sem import de Scope? Retorna string[]?

---

## 12. Service de Device Registration

Arquivo: `apps/api/src/services/device-registration-service.ts`

- Importa `Scope` de `../domain/types.js`
- Método `register()` retorna `scopes: result.scopes` direto (sem cast)
- Sem erro de tipo `readonly string[]`

**Validação:** Importa Scope? Retorna scopes sem erro?

---

## 13. Testes

Arquivo: `apps/api/src/testing/test-app.ts`

- `allScopes` continua funcionando (readonly Scope[])
- `buildDeterministicTestApp()` espalha `[...allScopes]` em seedDevice (não mais erro)

**Validação:** seedDevice usa spread para converter readonly para mutable?

---

## 14. Compilação

**Validação:** `npx tsc --noEmit` deve retornar 0 erros.

---

## Resumo de Validação

Marque cada item como ✅ ou ❌:

| # | Item | Status |
|---|------|--------|
| 1 | Migration 0003 (request_id + índices) | |
| 2 | AuditRepository (record, list, summarize) | |
| 3 | Plugin audit.ts (onResponse hook) | |
| 4 | Rotas /v1/audit/events e /v1/audit/summary | |
| 5 | Wiring no app.ts (plugin + rotas condicionais) | |
| 6 | Wiring no server.ts (PostgresAuditRepository) | |
| 7 | Tipo Scope inclui 'audit:read' | |
| 8 | deviceScopeSchema inclui 'audit:read' | |
| 9 | Migration 0002 CHECK constraint inclui 'audit:read' | |
| 10 | Contratos usam string[] para scopes | |
| 11 | DeviceRegistrationRepository sem import de Scope | |
| 12 | DeviceRegistrationService compila sem erro | |
| 13 | Test-app.ts compila sem erro | |
| 14 | `npx tsc --noEmit` retorna 0 erros | |
