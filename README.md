# Healthly

Suíte open source para gestão de clínicas multiprofissionais de saúde. O desktop Windows funciona localmente e sem internet; a API de sincronização e o aplicativo móvel são componentes opcionais e já compartilham um protocolo de batches cifrados de ponta a ponta.

[Guia para IAs](AI.md) · [Escopo e pendências](.docs/meta-healthly.md) · [Swagger e APIs](.docs/api.md) · [Comandos de gestão](.docs/operations.md) · [Instalação na VPS](.docs/vps-clinica.md)

[Guia de gestão, recepção e privacidade](.docs/gestao-e-privacidade.md)

[Portal do paciente, assinatura de relatórios, guia TISS e RNDS](.docs/portal-e-integracoes.md)

## Atendimento multiprofissional

O desktop e o portal oferecem 83 modelos de registro em 14 áreas e uma opção geral. Enfermagem oferece modelos distintos para enfermeiro, técnico e auxiliar. Em Nutrição, o profissional também pode preparar um plano alimentar por refeição e registrar a entrega da via assinada externamente. Consulte [os fluxos por profissão, as fontes e os limites de uso](.docs/cuidado-multiprofissional.md) e [as rotas da clínica](.docs/api-clinica.md).

O portal processa conteúdo clínico no servidor e cifra o corpo dos registros no PostgreSQL. O transporte de lotes entre dispositivos usa criptografia de ponta a ponta em um fluxo separado.

## Componentes

- `apps/desktop`: Tauri 2, Rust, React e TypeScript. Inclui pacientes, agenda, prontuário com adendos imutáveis, financeiro, documentos cifrados, relatórios, usuários, auditoria e backup.
- `apps/api`: Fastify e PostgreSQL para pareamento, diretório de dispositivos, transporte de batches cifrados, ACK idempotente e tickets WebSocket efêmeros.
- `apps/mobile`: Expo 58 e React Native, com chaves no SecureStore, projeção SQLite cifrada, fila offline, controle por papel e aplicação atômica dos batches.
- `packages/contracts`: contratos tipados entre a interface e os comandos Tauri.
- `packages/sync-protocol`: schemas compartilhados do protocolo de sincronização.

## Operação comercial

[Gestão de planos, mensalidades e licenças offline](.docs/comercial.md) · `npm run comercial -- ajuda`

## Clínica Multi-PC

O portal opcional em `/clinic/` permite trabalhar na mesma base em vários computadores. Cada clínica configura cargos e convida a própria equipe. O desktop Windows permite [cargos personalizados offline](.docs/cuidado-multiprofissional.md#cargos-no-desktop-offline), com migração inicial para o portal quando necessário. [Publicar na VPS](.docs/vps-clinica.md) · [Migração e homologação](.docs/clinica-multipc.md)

## Segurança e privacidade

O desktop usa SQLCipher, protege a chave local com DPAPI no Windows, deriva senhas com Argon2 e aplica autorização no backend Rust. Prontuários não são sobrescritos: correções são adendos auditáveis. Backups portáteis usam uma senha independente do perfil Windows. A sincronização é desabilitada por padrão e o aplicativo continua funcional sem API.

A API de sincronização isola recursos por clínica e dispositivo, usa tokens curtos, idempotência, rate limit e tickets WebSocket de uso único. Ela recebe somente envelopes já cifrados e assinados pelos clientes; não recebe a chave de sincronização, a chave privada ou o conteúdo clínico em texto legível. PostgreSQL/S3 reais e a revisão jurídica ainda exigem homologação antes do uso com dados clínicos reais.

## Requisitos de desenvolvimento

- Node.js 24 ou superior e npm 11 ou superior.
- Rust estável e toolchain C++ do Visual Studio para o desktop Windows.
- Strawberry Perl no `PATH` para compilar OpenSSL/SQLCipher no Windows.
- PostgreSQL 16+ e armazenamento S3 compatível apenas para executar a API real.

## Desenvolvimento

Use Node.js 24 e npm 11. Execute os comandos na raiz do repositório.

```sh
npm ci --include=dev
npm run doctor
npm run ops
```

| Quero executar                                          | Comando                                                 |
| ------------------------------------------------------- | ------------------------------------------------------- |
| Desktop completo no Windows com banco local             | `npm run dev`                                           |
| Interface desktop no navegador                          | `npm run dev:desktop:web`                               |
| API, PostgreSQL e S3 de desenvolvimento no Linux ou WSL | `npm run ops -- local-init` e `npm run ops -- local-up` |
| API com serviços já configurados                        | `npm run dev:api`                                       |
| Mobile com Expo                                         | `npm run dev:mobile`                                    |

No Windows, instale a ferramenta C++ do Visual Studio, Rust estável e Strawberry Perl antes de iniciar o Tauri. O desktop pode ser usado sem iniciar a API. Para gerar MSI e NSIS localmente, execute `npm run tauri -- build`. A assinatura Authenticode tem um workflow separado.

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

Consulte o [guia de operações](.docs/operations.md) para VPS, backups e recuperação, o [README da API](apps/api/README.md) para provisionamento e pareamento e o [README mobile](apps/mobile/README.md) para um aparelho físico.

## Estado de validação

A CI cobre tipagem, lint, testes, build web, backend Rust e ensaio de imagem com PostgreSQL e S3. Há testes HTTP entre o mobile e um servidor Fastify efêmero, além de testes do protocolo compartilhado e do cliente desktop. A homologação ainda depende de aparelho móvel físico, Windows de destino, certificado Authenticode, deploy na VPS de destino e revisão clínica e jurídica. Consulte o [relatório de prontidão](.docs/production-readiness.md).

## Documentação

- [Roteiro de verificação para IA](.docs/verification-handoff.md)
- [Publicar a API na VPS](.docs/deploy-rapido.md)
- [Índice da documentação técnica](.docs/README.md)
- [Software Design Document](.docs/software-design-document.md)
- [Decisões em aberto](.docs/open-decisions.md)
- [ADRs](.docs/decisions/)
- [Referência visual](.docs/reference/healthly-sdd.png)
- [Ícone mestre](.docs/brand/app-icon-master.png)

## Licença

AGPL-3.0-or-later. Consulte [LICENSE](LICENSE).
