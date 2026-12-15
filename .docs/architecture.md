# Arquitetura Healthly

## Visão Geral

O Healthly oferece um desktop local, sincronização opcional de envelopes cifrados entre dispositivos e um [portal multiprofissional](api-clinica.md). Só a sincronização usa criptografia de ponta a ponta. O portal processa o conteúdo no servidor e depende da proteção da chave CLINIC_DATA_KEY.

## Componentes

### API (`apps/api/`)

Servidor Fastify com PostgreSQL e S3. Responsável por:

- Autenticação de dispositivos via JWT de 15 minutos
- Transporte opaco de batches (envelopes cifrados)
- Auditoria de todas as requisições
- Geração de URLs pré-assinadas para upload
- WebSocket para tempo real

### Desktop (`apps/desktop/`)

App Tauri com backend Rust e frontend React. Responsável por:

- Sincronização E2E criptografada
- Banco SQLite local
- Motor de sync com backoff exponencial
- Interface desktop

### Mobile (`apps/mobile/`)

App React Native/Expo. Responsável por:

- Provisionamento de dispositivos
- Sincronização com desktop
- Interface mobile

### Sync Protocol (`packages/sync-protocol/`)

Schemas Zod, tipos e utilitários compartilhados:

- Validação estrita de envelopes
- Assinatura canônica Ed25519
- Criptografia AES-256-GCM

## Fluxos Principais

### Provisionamento

1. Operador executa `bootstrap-clinic.ts` com variáveis de ambiente
2. Cria clínica + dispositivo bootstrap no PostgreSQL
3. Gera enrollment token (HMAC-SHA256)
4. Bundle entregue por canal separado: clinicId, enrollment token, syncKey, keyId, fingerprint

### Registro de Dispositivo

1. Cliente envia `POST /v1/devices/register` com enrollment token
2. API valida token, cria dispositivo com scopes
3. Retorna deviceSecret (única exibição)
4. Cliente confirma fingerprint via `/v1/devices/peers`

### Autenticação

1. Cliente envia `POST /v1/auth/token` com deviceSecret
2. API retorna JWT de 15 minutos
3. JWT contém: sub, clinicId, deviceId, tokenType
4. Cada requisição valida JWT + dispositivo ativo

### Sincronização

1. Desktop cria envelope AES-256-GCM
2. Assina campos canônicos com Ed25519
3. Envia via `POST /v1/sync/push` ou `POST /v1/batches`
4. API valida origem, destino, permissões
5. Receptor baixa via `GET /v1/sync/pull` ou `GET /v1/batches`
6. Receptor valida assinatura, decifra, aplica mudanças
7. Envia ACK confirmando aplicação

### Auditoria

1. As rotas declaram ações de interesse para a auditoria em `config.auditAction`.
2. Mutações críticas gravam metadados de auditoria na própria transação. O hook `onSend` registra o resultado das demais operações auditadas com identidade verificada e das falhas HTTP. Os resultados são `success` abaixo de 400, `denied` entre 400 e 499 e `failure` a partir de 500.
3. Requisições sem identidade verificada geram metadados operacionais sem atribuição a clínica. Uma indisponibilidade da trilha é registrada no log do processo.
4. As duas rotas de consulta exigem identidade dedicada. A gravação da consulta precede a entrega do resultado. Provisionar o leitor e revogar um dispositivo registram o evento na mesma transação da operação.

[Auditoria e verificação](audit-validation.md)

## Isolamento Multi-Tenant

- Cada query filtra por `clinic_id`
- Dispositivos de uma clínica não veem dados de outra
- Scopes limitam ações por dispositivo
- Audit log é isolado por clínica

## Segurança

- JWT: 15 minutos, assinado com HMAC-SHA256
- Device secret: HMAC-SHA256 com pepper
- Enrollment token: HMAC-SHA256, uso único, TTL configurável
- Sync: Ed25519 (assinatura) + AES-256-GCM (payload)
- Uploads: URLs pré-assinadas S3, 5 minutos, SSE-S3
- Headers: Helmet + CORS controlado
- Rate limiting: global + por endpoint

## Decisões

Ver [decisions/](decisions/) para ADRs detalhados.
