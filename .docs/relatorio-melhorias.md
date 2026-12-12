# Relatório de melhorias do PsicoDesk

Revisão de 11 de dezembro de 2026. Escopo do checkout atual, incluindo desktop Windows, API, mobile, sincronização, distribuição e backups. A revisão considera as automações de operação já presentes no workspace.

Este relatório registra os achados da revisão original. Consulte o roteiro de verificação para conferir as mudanças posteriores, os testes executados e as pendências atuais. [Roteiro de verificação](verification-handoff.md)

## Resumo executivo

A próxima entrega deve priorizar a recuperação dos dados no desktop, que é a fonte de registro da clínica. Para a sincronização, os maiores ganhos vêm de garantir que cada alteração chegue ao destinatário autorizado e que o sistema consiga recuperar a fila depois de uma falha ou de um período offline. No uso diário, a entrada de horário do financeiro, a troca de profissional responsável e a busca em bases maiores merecem correção antes de novas telas.

**P0** indica bloqueio para o uso do fluxo afetado com dados reais. **P1** indica correção para o piloto. **P2** indica melhoria para a expansão. A prioridade da sincronização vale para o piloto que incluir API e mobile. A arquitetura com sincronização opcional permite avançar com a homologação local em paralelo. [Arquitetura local-first](decisions/001-single-pc-local-first.md) · [Sincronização opcional](decisions/004-optional-sync-and-mobile.md)

## P0 · Integridade dos dados e privacidade

### 1. Tornar a restauração do desktop recuperável após interrupção

A restauração portátil troca a pasta de documentos e depois grava o banco. Uma interrupção entre essas etapas pode deixar metadados e arquivos de versões diferentes. Se a limpeza da pasta de segurança falhar após a gravação do banco, o código ainda tenta voltar os documentos, e o comando tenta recuperar o banco a partir da cópia interna. A restauração interna cobre o banco. Seu nome tem precisão de segundos e é aberto diretamente, de modo que duas cópias no mesmo segundo podem usar o mesmo arquivo. [Instalação do backup portátil](../apps/desktop/src-tauri/src/infrastructure/portable_backup.rs#L344) · [Cópias internas](../apps/desktop/src-tauri/src/infrastructure/backup.rs#L12) · [Comandos de restauração](../apps/desktop/src-tauri/src/commands/backup.rs#L72)

**Melhoria.** Preparar e validar banco e arquivos antes da troca, usar identificador único na cópia interna e persistir o progresso para recuperar após reinício. Pausar a sincronização durante a troca. Separar a limpeza das cópias temporárias da decisão de concluir ou reverter a restauração. Na interface, indicar claramente a diferença de cobertura entre a cópia interna e a portátil.

**Aceite.** Em dois perfis Windows, restaurar banco e documento sintéticos, abrir o documento e conferir a integridade. Repetir com interrupção entre etapas, falha de disco e duas cópias no mesmo segundo. Após reabrir o app, banco e documentos devem corresponder à mesma versão.

### 2. Fazer a fila desktop sobreviver a falhas, expiração e edições concorrentes

O worker marca itens como `sending` antes de salvar o envelope, em operações separadas. A próxima consulta considera `pending` e `failed`. Se houver interrupção entre as gravações, itens podem ficar fora dos próximos envios. O envelope salvo expira em dez minutos e é reutilizado em novas tentativas, enquanto a API rejeita envelopes expirados. Há ainda uma corrida se o cadastro for editado durante o envio. O trigger reaproveita a linha da fila, e a confirmação marca o item enviado pelo ID, sem conferir a revisão transmitida. Isso pode marcar uma alteração mais nova como entregue quando apenas a anterior foi enviada. [Worker desktop](../apps/desktop/src-tauri/src/sync/runtime.rs#L279) · [Estados da fila](../apps/desktop/src-tauri/src/sync/repository.rs#L188) · [Trigger de atualização](../apps/desktop/src-tauri/migrations/0002_sync.sql#L85) · [Expiração no servidor](../apps/api/src/services/batch-service.ts#L44)

**Melhoria.** Gravar envelope e estado da fila na mesma transação, confirmar por ID e revisão, recuperar itens órfãos na inicialização e tratar a expiração sem perder alterações locais. Preservar a idempotência quando a API já recebeu o lote e a confirmação de rede se perdeu. Separar no painel os estados de envio, importação e ação necessária.

**Aceite.** Após queda entre gravações, edição durante envio, resposta perdida e pausa superior a dez minutos, a versão mais recente chega ao destino e o progresso da fila continua.

### 3. Restringir a projeção mobile por destinatário antes de cifrar

O desktop agrega registros de vários tipos, inclusive corpo de prontuário, para o dispositivo pareado. A montagem do envelope usa a fila sem aplicar uma política de projeção por papel ou vínculo com paciente. O papel exibido no mobile vem de um campo editável no provisionamento, e o importador materializa o conteúdo recebido sem aplicar um filtro de papel. A assinatura e a criptografia protegem o transporte. A autorização sobre o conteúdo entregue precisa ser aplicada no remetente, que conhece os vínculos clínicos. [Gatilhos da fila](../apps/desktop/src-tauri/migrations/0002_sync.sql#L118) · [Montagem do lote](../apps/desktop/src-tauri/src/sync/runtime.rs#L503) · [Provisionamento mobile](../apps/mobile/src/auth/authService.ts#L78) · [Materialização](../apps/mobile/src/database/projectionMaterializer.ts#L41)

**Melhoria.** Vincular o pareamento a um papel e escopo definidos no desktop por usuário autorizado. Montar uma projeção mínima por destinatário, respeitando o vínculo com o paciente e campos permitidos. Versionar o escopo do pareamento e tratar redução de acesso e troca de chave explicitamente.

**Aceite.** Os fixtures de recepção, financeiro e psicologia recebem conjuntos diferentes. O teste inspeciona os dados entregues e o cache local com dados sintéticos para confirmar que conteúdo fora do escopo ficou no desktop.

## P1 · Fluxos do piloto

### 4. Corrigir horário de recebimentos e revisão de cobranças

O formulário preenche `datetime-local` com a hora UTC e interpreta esse valor como local ao salvar. Confirmei que, em São Paulo, um instante correspondente a 12h locais foi sugerido como 15h e persistido três horas à frente. Também executei as migrations em SQLite em memória. Ao quitar uma cobrança, o estado da fila muda para `paid`, mas a revisão permanece em 1. O materializador mobile ignora uma atualização quando já possui revisão igual ou superior. A cobrança pode continuar pendente no celular mesmo após a quitação no desktop. [Formulário de recebimento](../apps/desktop/src/features/finance/components/PaymentForm.tsx#L27) · [Trigger de cobrança](../apps/desktop/src-tauri/migrations/0002_sync.sql#L140) · [Controle de revisões mobile](../apps/mobile/src/database/projectionMaterializer.ts#L41)

**Melhoria e aceite.** Usar um conversor comum para data/hora local e UTC e versionar cobranças a cada alteração, com migração para instalações existentes. Testar em `America/Sao_Paulo` e UTC e confirmar recepção do estado quitado no mobile após receber antes o estado pendente.

### 5. Bloquear o mobile sem desfazer o pareamento

Na inicialização, a sessão offline é restaurada a partir das credenciais locais. A limpeza por revogação está no tratamento dessa inicialização. Durante o uso normal, a renovação pode falhar e o provider de sincronização apresenta uma falha genérica. Há também caminhos assíncronos de renovação e limpeza que merecem coordenação para evitar que uma resposta anterior reaplique a sessão após a saída. [Sessão e renovação](../apps/mobile/src/auth/AuthProvider.tsx#L68) · [Saída e acesso ao token](../apps/mobile/src/auth/AuthProvider.tsx#L120) · [Tratamento de sincronização](../apps/mobile/src/sync/SyncProvider.tsx#L46)

**Melhoria e aceite.** Adicionar bloqueio local ao voltar do segundo plano e por inatividade, com autenticação do aparelho ou PIN conforme a política da clínica. Tratar revogação confirmada em qualquer entrada de rede, coordenar renovação e limpeza e definir por quanto tempo os dados podem ser consultados offline. No piloto, testar perda de rede, revogação, saída durante sincronização e troca de dispositivo.

### 6. Completar o vínculo entre paciente e profissional

O vínculo clínico pode ser criado no cadastro inicial, e agenda e prontuário passam por essa autorização. O fluxo de edição do paciente atua nos dados cadastrais e não oferece transferência de responsabilidade. A clínica precisa tratar substituição, ausência de profissional e correção de vínculo sem manipulação manual do banco. [Cadastro e edição do paciente](../apps/desktop/src-tauri/src/commands/patients.rs#L59) · [Persistência do vínculo](../apps/desktop/src-tauri/src/infrastructure/database/patients.rs#L56) · [Autorização do prontuário](../apps/desktop/src-tauri/src/commands/clinical.rs#L16)

**Melhoria e aceite.** Incluir um painel de vínculos com permissão própria, registro de quem concedeu ou removeu o acesso e atualização do escopo mobile. Em teste com dois psicólogos, o profissional novo passa a atender o paciente e o anterior perde o acesso conforme a política aprovada pela clínica.

### 7. Fazer a busca funcionar com bases maiores

A lista de pacientes limita o resultado a 200, o seletor local de pacientes a 500 e o seletor filtra apenas as opções já recebidas. A exportação de documento busca o registro pela lista geral limitada a 500, o que pode impedir exportar um documento antigo mesmo com o ID válido. [Consultas de pacientes](../apps/desktop/src-tauri/src/infrastructure/database/patients.rs#L13) · [Seletor de opções](../apps/desktop/src/shared/components/OptionPicker.tsx#L27) · [Exportação por lista](../apps/desktop/src-tauri/src/commands/documents.rs#L132) · [Consulta de documentos](../apps/desktop/src-tauri/src/infrastructure/database/documents.rs#L9)

**Melhoria e aceite.** Buscar pacientes no backend com paginação, consultar documentos diretamente pelo ID com autorização e adicionar navegação de teclado aos seletores. Validar agenda, prontuário, cobrança e exportação com uma base sintética acima dos limites atuais.

### 8. Dar ao operador um caminho visível para resolver pendências

O painel do desktop mostra a quantidade de conflitos e a última falha. O mobile materializa os lotes recebidos e mostra estado de sincronização. Para o piloto, falta comprovar como um aparelho novo recupera o recorte autorizado e como a clínica resolve uma pendência sem editar o banco ou recriar o pareamento às cegas. [Painel desktop](../apps/desktop/src/features/settings/components/SyncSettingsPanel.tsx#L211) · [Fila e recebimento mobile](../apps/mobile/src/sync/BatchEngine.ts#L91) · [Painel mobile](<../apps/mobile/app/(tabs)/dashboard.tsx#L8>)

**Melhoria e aceite.** Oferecer fila de pendências com estado, motivo seguro, horário, tentativa controlada e visão de quais itens precisam de decisão. Criar carga inicial autorizada para novos pareamentos e um fluxo para reconciliar depois de expiração ou reinstalação. Validar que um aparelho novo recebe o necessário com histórico sintético já entregue a um aparelho anterior.

### 9. Fechar a operação de deploy e recuperação da VPS

O deploy já ensaia a restauração antes da migration. O dump externo usa `PGSERVICE`, enquanto a migration usa `DATABASE_URL` ou uma URL separada. O guia exige que apontem para o mesmo banco, mas essa correspondência depende da configuração do operador. Os timers agendam cópias. A recepção de alertas e o período real de recuperação ainda precisam ser demonstrados. [Ordem do deploy](../apps/api/ops/scripts/deploy.sh#L41) · [Backup externo](../apps/api/ops/scripts/backup-postgres.sh#L28) · [Guia de operações](operations.md)

**Melhoria e aceite.** Verificar a identidade do banco alvo antes de aplicar migrations e fazer a operação falhar se a cópia vier de outro banco. Em staging, executar deploy, retorno à imagem anterior com o schema vigente, recuperação do banco e dos objetos e disparo de alerta por cópia ausente. Registrar o tempo observado de recuperação e a janela de perda tolerada. Para Windows, instalar o artefato assinado em máquina limpa e demonstrar a volta de versão com um backup prévio. [Workflow de assinatura](../.github/workflows/release-desktop.yml)

## P2 · Qualidade de uso e evolução

| Frente                      | Melhoria proposta                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Prontuário**              | Proteger texto ainda em edição ao fechar painel, navegar ou bloquear a sessão. Definir rascunho cifrado e separado do registro definitivo, com descarte e indicação visível de que o texto ainda está em edição. [Formulário clínico](../apps/desktop/src/features/clinical-records/components/ClinicalRecordForm.tsx)                                                                                                                                          |
| **Documentos**              | Revisar com a clínica os modelos de declaração, recibo e consentimento. Adicionar prévia e saída PDF conforme os requisitos validados. Antes de exportar, mostrar destino e formato, porque a exportação atual grava texto legível em Documentos e usa o título no nome do arquivo. [Formulário de documentos](../apps/desktop/src/features/documents/components/DocumentForm.tsx#L15) · [Exportação](../apps/desktop/src-tauri/src/commands/documents.rs#L162) |
| **Agenda e acessibilidade** | Mostrar datas exatas da semana e oferecer acesso rápido a hoje. Validar navegação por teclado, retorno de foco dos painéis e seleção em listas extensas com usuários de recepção. [Agenda](../apps/desktop/src/features/scheduling/pages/SchedulingPage.tsx#L19) · [Seletor](../apps/desktop/src/shared/components/OptionPicker.tsx#L38)                                                                                                                        |
| **Primeiro uso**            | Oferecer um roteiro dentro do app para criar os perfis, conferir o vínculo inicial, gerar código de recuperação, exportar backup e ensaiar a restauração. Para o mobile, avaliar um bundle importável com validade curta e confirmação do peer para reduzir a digitação de IDs e chaves. [Checklist do primeiro cliente](production-readiness.md#checklist-do-primeiro-cliente-local) · [Tela de pareamento](../apps/mobile/app/login.tsx#L67)                  |

## Ordem sugerida

1. **Próxima entrega desktop.** Corrigir restauração e horário de recebimentos. Testar a troca de profissional e a busca com volume realista. Homologar em Windows com dados sintéticos.
2. **Antes do piloto com sincronização.** Fechar projeção por destinatário, fila recuperável, revisionamento de cobranças, revogação e carga inicial. Testar interrupções com API, banco e clientes reais.
3. **Operação e expansão.** Ensaiar deploy, rollback e recuperação na VPS de staging. Depois priorizar rascunhos, documentos e agenda conforme o uso do piloto.

## Como a revisão foi feita

Os achados usam as migrations, os comandos e as telas do checkout. O horário de recebimento e a revisão de cobrança foram conferidos com dados sintéticos em Node e SQLite em memória. Os demais riscos foram identificados por leitura do código e têm critérios de aceite para validação posterior.

Tipagem, lint e 92 testes passaram com Node 24. A auditoria de dependências de produção retornou quatro alertas moderados e zero altos ou críticos. O acesso ao socket Docker impediu a execução do Compose neste host. A homologação em Windows instalado, aparelho móvel físico e VPS permanece pendente.
