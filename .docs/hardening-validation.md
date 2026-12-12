# Documento de Validação — Hardening PsicoDesk

Este documento serve para uma IA verificar se todas as melhorias de segurança e operação foram implementadas corretamente.

---

## 1. Escopo `audit:read` no Bootstrap

**Arquivo:** `apps/api/src/bootstrap-clinic.ts`

**Validação:** A linha 31-39, o array `scopes` deve incluir `'audit:read'`:
```ts
const scopes = [
  'batches:read', 'batches:write', 'sync:read', 'sync:write',
  'uploads:write', 'realtime:connect', 'devices:read', 'audit:read',
];
```

---

## 2. Swagger Apenas em Desenvolvimento

**Arquivo:** `apps/api/src/app.ts`

**Validação:** O `app.register(swagger, ...)` e `app.register(swaggerUi, ...)` estão DENTRO do bloco `if (!dependencies.production)`.

---

## 3. Plugin de Auditoria Obrigatório

**Arquivo:** `apps/api/src/app.ts`

**Validação:**
- `auditRepository` em `AppDependencies` é `AuditRepository` (sem `?`)
- `await app.register(auditPlugin, ...)` é chamado SEM condicional

---

## 4. Try/Catch no Plugin de Auditoria

**Arquivo:** `apps/api/src/plugins/audit.ts`

**Validação:** O hook `onResponse` tem `try/catch` ao redor de `options.auditRepository.record(...)` e loga erro com `request.log.error`.

---

## 5. Security Headers (Helmet)

**Arquivo:** `apps/api/src/app.ts`

**Validação:**
- `import helmet from '@fastify/helmet'` existe
- `await app.register(helmet, { contentSecurityPolicy: false })` está registrado

---

## 6. CORS Controlado

**Arquivo:** `apps/api/src/app.ts`

**Validação:**
- `import cors from '@fastify/cors'` existe
- `await app.register(cors, { origin: dependencies.production ? false : [...] })`
- Em produção, `origin: false` (bloqueia tudo)
- Em dev, lista de origins: `['http://localhost:1420', 'http://localhost:5173', 'http://localhost:3000']`

---

## 7. Upload Double Extension Fix

**Arquivo:** `apps/api/src/services/upload-service.ts`

**Validação:**
- Usa `allLower.split('.')` em vez de `extname()`
- Verifica a ÚLTIMA extensão contra a allowlist
- Arquivo `report.pdf.exe` teria `.exe` detectado e seria bloqueado

---

## 8. Backup Retenção

**Arquivo:** `apps/api/ops/scripts/backup-postgres.sh`

**Validação:**
- `BACKUP_RETENTION_DAYS` é definido (default 30)
- `find "$BACKUP_DIR" -name 'psicodesk-*.dump*' -mtime "+$BACKUP_RETENTION_DAYS" -delete` existe no final

---

## 9. Backup Checksum

**Arquivo:** `apps/api/ops/scripts/backup-postgres.sh`

**Validação:**
- `sha256sum "$dump" > "$temp_dir/postgres.dump.sha256"` é executado após o dump

---

## 10. Backup Disk Space Check

**Arquivo:** `apps/api/ops/scripts/backup-postgres.sh`

**Validação:**
- `df --output=avail` verifica espaço livre
- Sai com erro se < 2 GiB disponível

---

## 11. Unhandled Rejection Handler

**Arquivo:** `apps/api/src/server.ts`

**Validação:**
- `process.on('unhandledRejection', ...)` existe
- Loga erro e chama `shutdown()`

---

## 12. Uncaught Exception Handler

**Arquivo:** `apps/api/src/server.ts`

**Validação:**
- `process.on('uncaughtException', ...)` existe
- Loga erro e chama `shutdown()`

---

## 13. trustProxy Production Warning

**Arquivo:** `apps/api/src/config.ts`

**Validação:**
- `loadConfig()` tem `if (config.NODE_ENV === 'production' && !environment.TRUSTED_PROXY)`
- Emite `console.warn` sobre rate limiting/auditoria incorretos

---

## 14. `audit:read` em Migrations

**Arquivo:** `apps/api/migrations/0002_device_enrollment_and_batch_cursor.sql`

**Validação:** CHECK constraint inclui `'audit:read'` no array de scopes permitidos.

---

## 15. `audit:read` em Sync Protocol

**Arquivo:** `packages/sync-protocol/src/schemas.ts`

**Validação:** `deviceScopeSchema` enum inclui `'audit:read'`.

---

## 16. Rotas de Auditoria Registradas

**Arquivo:** `apps/api/src/app.ts`

**Validação:** `await app.register(auditRoutes(dependencies.auditRepository))` é chamado SEM condicional.

---

## 17. Test App sem Erro de Tipo

**Arquivo:** `apps/api/src/testing/test-app.ts`

**Validação:**
- `auditRepository: {} as any` está presente no `buildApp({...})`
- Não há erro de `exactOptionalPropertyTypes`

---

## 18. Compilação

**Comando:** `cd apps/api && npx tsc --noEmit`

**Validação:** Apenas erros pré-existentes de tipagem de módulos (`pg`, `ws`) devem aparecer. Nenhum erro em arquivos modificados.

---

## Resumo

| # | Item | Arquivo | Status |
|---|------|---------|--------|
| 1 | `audit:read` no bootstrap | `bootstrap-clinic.ts` | |
| 2 | Swagger só em dev | `app.ts` | |
| 3 | Audit plugin obrigatório | `app.ts` | |
| 4 | Try/catch no audit plugin | `plugins/audit.ts` | |
| 5 | Helmet security headers | `app.ts` | |
| 6 | CORS controlado | `app.ts` | |
| 7 | Upload double extension fix | `upload-service.ts` | |
| 8 | Backup retenção | `backup-postgres.sh` | |
| 9 | Backup checksum | `backup-postgres.sh` | |
| 10 | Backup disk space check | `backup-postgres.sh` | |
| 11 | Unhandled rejection handler | `server.ts` | |
| 12 | Uncaught exception handler | `server.ts` | |
| 13 | trustProxy warning | `config.ts` | |
| 14 | `audit:read` migration 0002 | `migrations/0002_...` | |
| 15 | `audit:read` sync protocol | `schemas.ts` | |
| 16 | Audit routes registradas | `app.ts` | |
| 17 | Test app compila | `test-app.ts` | |
| 18 | `tsc --noEmit` limpo (exceto pg/ws) | — | |
