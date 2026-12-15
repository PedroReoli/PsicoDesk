# Verificação da auditoria para IA

## Contratos a preservar

- A consulta de auditoria exige um JWT de dispositivo ativo com escopo `audit:read`. O JWT determina a clínica. Os endpoints são `GET /v1/audit/events` e `GET /v1/audit/summary`. As respostas incluem `Cache-Control: no-store`.
- Rotas marcadas com `auditAction` geram eventos técnicos. A cobertura inclui emissão de token, registro, diretório de dispositivos, envio, leitura do envelope, ACK, remoção, sync legado, URL de upload, emissão de ticket e consultas de auditoria.
- Para eventos HTTP, grave apenas identificadores verificados, ação do servidor, horário, resultado, correlação gerada pela API e status HTTP. O servidor deve manter token, ticket, corpo, nome de documento e conteúdo de envelope fora da trilha. Requisições sem identidade confirmada seguem para o log operacional com ação, correlação e status.
- Registro de dispositivo, criação e entrega de lote, ACK, remoção, envio legado, bootstrap e manutenção de acesso gravam os eventos junto com a alteração persistida. A abertura de acesso por token, ticket ou URL assinada e a consulta da trilha dependem da gravação antes de entregar a resposta. As demais ações auditadas registram falhas de gravação no log operacional.
- O provisionamento de sincronização exclui `audit:read`. A identidade dedicada é provisionada pelo comando operacional `node dist/maintenance.js provision-auditor <clinic-id> <device-id> <nome>`. Injete `AUDITOR_DEVICE_SECRET`, `DEVICE_SECRET_PEPPER` e `DATABASE_URL` do cofre. Use uma credencial nova e conferida para a clínica. Tokens de sincronização anteriores perdem o acesso de auditoria ao passar pela migration 0004.
- O cursor é decimal e a lista ordena pelo ID decrescente. O próximo cursor usa o ID do último item exibido e aparece somente quando existe outra página. O resumo conta a própria clínica numa janela de sete dias.

[Plugin](../apps/api/src/plugins/audit.ts) · [Rotas](../apps/api/src/routes/audit.ts) · [Repositório](../apps/api/src/repositories/postgres/audit-repository.ts) · [Manutenção](../apps/api/src/maintenance.ts)

## Verificações que a IA deve executar

| Cenário                                                      | Resultado esperado                                                   |
| ------------------------------------------------------------ | -------------------------------------------------------------------- |
| Sem JWT e com credencial revogada                            | 401                                                                  |
| JWT de sincronização em qualquer consulta                    | 403                                                                  |
| Duas clínicas com identidades de auditoria                   | Cada identidade recebe a sua própria trilha                          |
| Consulta com filtro, limite e cursor sob novas inserções     | Páginas descendentes sem repetição, só com o resultado pedido        |
| Cabeçalho de correlação definido pelo cliente                | Evento correlacionado com UUID gerado pela API                       |
| Falha de escrita e tentativa de ler a trilha                 | 503 e nenhum resultado de consulta                                   |
| Erro de credencial sem identidade verificada                 | Log operacional; nenhuma tentativa de inserir UUID fictício no banco |
| Atualização de banco com qualquer variante publicada da 0002 | Migrador valida o checksum conhecido e conclui 0003 e 0004           |
| Falha de escrita no evento de criação de lote                | HTTP 503 e o lote continua ausente do PostgreSQL                     |
| Falha na verificação do arquivo de auditoria                 | Os eventos selecionados continuam no banco                           |
| Credencial PostgreSQL da API tenta apagar a trilha           | PostgreSQL nega a ação                                               |
| Deploy e restauração com dados sintéticos                    | Ensaio PostgreSQL demonstra schema e eventos, além do fluxo E2E      |

Execute `npm ci --include=dev`, `npm run typecheck`, `npm run lint`, `npm test` e `npm run build` com Node 24. Para PostgreSQL e S3 em contêineres de teste, execute `apps/api/ops/scripts/check-container.sh`. Use os testes HTTP e a leitura das migrations para marcar cada cenário. Separe validação simulada, execução nativa, contêiner e staging na evidência. [Testes HTTP](../apps/api/src/routes/audit.test.ts) · [Ensaio de contêineres](../apps/api/ops/scripts/check-container.sh)

## Auditoria local no desktop

Em Configurações, **Auditoria deste computador** consulta o SQLCipher via comando Tauri. O Rust confere o papel Owner ou Admin, retorna até 25 resultados em ordem decrescente com cursor decimal, registra a leitura e entrega ação, responsável, horário e resultado. Em teste, valide também as tentativas de acesso por papéis sem permissão, a combinação dos filtros de paciente e resultado, a identificação de homônimos pelo nome de usuário e a ausência de metadados e IDs de entidades na resposta. A restauração portátil registra conclusão no banco restaurado e mantém a cópia de segurança para recuperação. [Comando desktop](../apps/desktop/src-tauri/src/commands/audit.rs) · [Consulta SQL](../apps/desktop/src-tauri/src/infrastructure/database/audit.rs) · [Interface e testes](../apps/desktop/src/features/settings/components/LocalAuditPanel.test.tsx)
