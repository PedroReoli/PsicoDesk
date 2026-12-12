# Documentação PsicoDesk

Guia de navegação para desenvolvedores, operadores e futuras IAs.

## Por onde começar?

| Perfil                   | Comece por                                                 | Depois leia                                                                                    |
| ------------------------ | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Novo desenvolvedor**   | [software-design-document.md](software-design-document.md) | [decisions/](decisions/), código de `packages/sync-protocol/`                                  |
| **Operador de VPS**      | [operations.md](operations.md)                             | [production-readiness.md](production-readiness.md)                                             |
| **IA auxiliando código** | [Roteiro de verificação](verification-handoff.md)          | [hardening-validation.md](hardening-validation.md), [audit-validation.md](audit-validation.md) |
| **Clínica aderindo**     | (ver README.md raiz)                                       | [Primeira instalação](production-readiness.md#checklist-do-primeiro-cliente-local)             |

## Índice

### Arquitetura e Decisões

- [software-design-document.md](software-design-document.md) — SDD completo
- [decisions/001-single-pc-local-first.md](decisions/001-single-pc-local-first.md) — ADR: local-first
- [decisions/002-open-source-license.md](decisions/002-open-source-license.md) — ADR: licença
- [decisions/003-no-modal-interactions.md](decisions/003-no-modal-interactions.md) — ADR: sem modais
- [decisions/004-optional-sync-and-mobile.md](decisions/004-optional-sync-and-mobile.md) — ADR: sync opcional
- [open-decisions.md](open-decisions.md) — decisões pendentes

### Operações

- [operations.md](operations.md) — deploy, backup, restore, troubleshooting
- [production-readiness.md](production-readiness.md) — checklist pré-produção
- [troubleshooting.md](troubleshooting.md) — diagnóstico de VPS, auditoria e recuperação
- [glossary.md](glossary.md) — termos técnicos e de domínio

### Validação para IA

- [verification-handoff.md](verification-handoff.md) — comandos, evidências esperadas e critérios de homologação
- [hardening-validation.md](hardening-validation.md) — verificações de segurança e operação
- [audit-validation.md](audit-validation.md) — contrato e cenários de verificação da auditoria

### Outros

- [relatorio-melhorias.md](relatorio-melhorias.md) — relatório anterior de riscos e propostas
- [reference/psicodesk-sdd.png](reference/psicodesk-sdd.png) — diagrama visual do SDD

## Convenções

- Todos os schemas usam Zod para validação
- Erros são centralizados em `domain/errors.ts`
- Scopes seguem o formato `recurso:acao`
- IDs são sempre UUID v4
- Timestamps são ISO 8601 em UTC
- [deploy-rapido.md](deploy-rapido.md) — preparar a VPS, publicar a API e ensaiar recuperação e alertas
