# Healthly — Documentação do Sistema

[Atendimento multiprofissional](cuidado-multiprofissional.md) · [API clínica e auditoria](api-clinica.md)

Documentação completa para desenvolvedores, operadores e IAs que trabalham com o Healthly.

## Índice

- [Escopo e pendências do Healthly](meta-healthly.md)
- [Arquitetura](architecture.md) — visão geral, componentes, fluxos
- [API](api.md) — endpoints, autenticação, schemas
- [Sync Protocol](../packages/sync-protocol/README.md) — sincronização E2E criptografada
- [Banco de Dados](database.md) — schema, migrations, constraints
- [Operações](operations.md) — deploy, backup, monitoramento
- [Publicação na VPS](deploy-rapido.md) — preparação, staging e promoção do digest
- [Decisões](decisions/) — ADRs (Architecture Decision Records)
- [Roteiro de verificação para IA](verification-handoff.md) — comandos e evidências esperadas para desktop, API, deploy e mobile
- [Verificação de segurança](hardening-validation.md) — controles e resultados dos ensaios
- [Troubleshooting](troubleshooting.md) — problemas comuns e soluções
- [Primeira instalação](production-readiness.md#checklist-do-primeiro-cliente-local) — guia para novas clínicas
- [Glossário](glossary.md) — termos de domínio

## Visão Geral

Healthly é um sistema de gestão para clínicas multiprofissionais de saúde com sincronização E2E criptografada.

### Pilares

1. **Local-first**: dados residem no dispositivo local
2. **E2E encryption**: payloads são cifrados no cliente, a API transporta envelopes opacos
3. **Multi-tenant estrito**: isolamento por clínica e dispositivo
4. **Auditoria técnica** registra ações críticas da API e consultas à trilha

### Componentes

```
┌─────────────────┐     ┌──────────────────────────────────────┐
│   Desktop       │     │              API                     │
│   (Tauri)       │────▶│   ┌──────────┐    ┌───────────────┐  │
│                 │E2E  │   │  Auth    │    │  Batches      │  │
│  • SQLite       │     │   └──────────┘    └───────────────┘  │
│  • Sync Engine  │     │   ┌──────────┐    ┌───────────────┐  │
│  • WebSocket    │     │   │  Audit   │    │  Realtime     │  │
│                 │     │   └──────────┘    └───────────────┘  │
└─────────────────┘     └──────────────────────────────────────┘
                               │              │
                         ┌─────┴──────┐  ┌────┴────┐
                         │ PostgreSQL │  │  S3     │
                         │ (metadados)│  │ (blobs) │
                         └────────────┘  └─────────┘
```

## Convenções

- **Escopos**: `recurso:acao` (ex: `batches:read`, `audit:read`)
- **IDs**: UUID v4 para entidades
- **Timestamps**: ISO 8601 em UTC
- **Erros**: centralizados em `domain/errors.ts` com códigos semânticos
- **Validação**: Zod em todas as boundaries (HTTP, DB, sync)
- **Schemas**: tipagem forte, zero `any` em produção

## Stack Técnica

| Camada  | Tecnologia                |
| ------- | ------------------------- |
| API     | Fastify, PostgreSQL, S3   |
| Desktop | Tauri 2, React 19, SQLite |
| Mobile  | React Native, Expo        |
| Sync    | Ed25519 + AES-256-GCM     |
| Testes  | Vitest, node:test         |
