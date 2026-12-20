# API do Healthly Clínica

O portal usa a origem da API e o prefixo `/clinic/api`. O desktop mantém seu banco local independente. Para transferir uma base inicial, consulte [Clínica Multi-PC](clinica-multipc.md). As rotas de sincronização de dispositivos usam outra autenticação.

A área em `/clinic/paciente` tem autenticação própria. Consulte [ativação, assinatura, TISS e RNDS](portal-e-integracoes.md). Os contratos e exemplos estão nas seções Portal do paciente, Convênios e RNDS do Swagger.

[Gestão, privacidade, permissões e ações do paciente](gestao-e-privacidade.md)

## Contrato

Use HTTPS e JSON. Envie `X-Healthly-Clinic: 1` nas escritas. O login devolve o cookie HttpOnly `healthly_clinic`, com SameSite Strict, Secure em produção e duração máxima de oito horas. O portal envia `X-Healthly-Actor` com o ID do profissional e `X-Healthly-Session` com o valor de `sessionBinding` de `GET /me` para detectar troca de conta entre abas. A identidade efetiva vem do cookie. Respostas clínicas usam no-store. Nunca coloque segredos nem texto clínico na URL.

| Método e caminho | Uso e autorização |
| --- | --- |
| POST /session/activity | Sem corpo. Em caso de interação humana, atualiza a atividade da sessão vigente e retorna 204. Uma sessão vencida recebe 401. |
| POST /activate, /login, /logout | Ativação com código, acesso com clinicId, username, password e factor quando habilitado, encerramento da sessão. |
| GET /me | Usuário, clínica, área, cargo, escopo e permissões atuais. |
| GET /research/reviews | Agenda de conferências internas com totais da clínica, exige leitura de Pesquisa. |
| GET e POST /research | Protocolos e pareceres. Permissão independente research. |
| GET /team | Cargos e equipe para quem lê o módulo. |
| GET /roles/:id/impact e GET /roles/:id/history | Titular confere as contas afetadas e as versões disponíveis na auditoria online. |
| POST /roles, PUT /roles/:id | Titular configura permissões e linkedPatientsOnly. Atualização exige version. |
| POST /team, PUT /team/:id | Titular convida ou altera cargo e situação. Desativação encerra as sessões. |
| PUT /team/:id/profile | Titular informa discipline, registration e specialty opcional. O perfil não concede acesso. |
| POST /team/:id/reset, /team/:id/revoke | Titular reinicia credenciais ou invalida as sessões, inclusive as próprias. |
| GET /professionals | Diretório de profissionais ativos para cadastro ou agenda. |
| GET e PUT /patients/:id/links | Titular consulta ou substitui os vínculos. PUT recebe uma lista de até 100 UUIDs da clínica. |
| GET /care/patients | Exige leitura de cadastro e prontuário. Retorna identificação mínima de vinculados, até 100 por página. |
| GET /care/templates | Exige leitura de prontuário. Retorna títulos e campos permitidos para a área atual. |
| GET /patients/:id/encounters | Histórico por paciente, limitado a vinculados, até 100 por página. Sem vínculo, o conjunto é vazio. |
| GET /patients/:id/encounters/:entryId | Lê uma evolução compartilhada ou adendo do paciente. Exige leitura em prontuários e vínculo atual. Mantém o formato de um item da listagem. |
| POST /patients/:id/encounters | Exige escrita e vínculo. Valida modelo, campos e eventual agendamento. Retorna id e version. |
| GET e POST /entries/:module | Módulos patients, schedule, records, billing, payments e documents. Leitura aceita patientId e before. Escrita recebe data e requestId opcional. |
| PUT /entries/:module/:id | Atualização com data e version. Registros clínicos e pagamentos rejeitam edição. |
| GET /patients/:id/restricted-notes | Lista somente anotações do autor autenticado para este paciente, em páginas de 50 com before. Exige vínculo e leitura de prontuários. |
| GET /patients/:id/restricted-notes/:entryId | Lê uma anotação restrita ou adendo da conta atual com vínculo e leitura de prontuários. Outro autor recebe 404. |
| POST /patients/:id/restricted-notes | Escrita com vínculo. Envie requestId UUID, body com 10 a 20.000 caracteres e amendmentOf opcional, limitado a uma anotação da mesma conta e paciente. |
| GET /patients/:id/care-reports | Versões do autor por paciente, com até 25 eventos por página. Aceita before. |
| POST /patients/:id/care-reports | Cria uma minuta, registra revisão ou documenta a entrega externa. Retorna o id do evento. |
| POST /patients/:id/care-reports/:reportId/print | Valida a versão revisada vigente e registra o pedido de impressão. O cliente imprime uma minuta sem assinatura. |
| GET /reports/attendance | Contagem por profissional, tipo e situação. Exige leitura de reports e schedule. |
| GET /reports | Contagens administrativas limitadas aos módulos e ao escopo do usuário. |
| GET /audit | Só titular. Filtros result, staffId, patientId, resourceId e before. Até 50 eventos do portal por página. |
| POST /import/code, /import | Autorização do titular e importação de base vazia com código Bearer temporário. |

### Conferência e histórico de cargos

1. Consulte `GET /team` para obter a configuração do cargo. A leitura de Equipe permite consultar o diretório. A edição e os dois endpoints a seguir são exclusivos do titular.
2. Em `GET /roles/:id/impact`, confira se `version` ainda é a versão carregada. A resposta contém `staff` com identificação e estado das contas, `accounts` com as contagens e `membership` para detectar mudança de composição. Uma conta desativada conta como inativa mesmo sem ativação prévia.
3. Envie a configuração completa em `PUT /roles/:id`, com `version` e `expectedMembership` igual ao valor de `membership` consultado. A gravação compara a versão e a composição da equipe na transação da clínica. Se receber 409, releia a equipe e revise a mudança. Para preservar integrações anteriores, a API aceita a ausência de `expectedMembership`. Nesse caso, apenas a concorrência de versão do cargo é verificada. O portal sempre envia os dois campos ao editar.
4. Consulte `GET /roles/:id/history` para obter até 50 gravações em ordem decrescente. Envie `next` como `before` para continuar. O evento `clinic.role.saved` guarda a versão, os níveis por módulo e escopos anterior e atual, a indicação de mudança de nome e as contagens da equipe. Não guarda os nomes das contas afetadas nem o valor de `membership`. Em registros antigos, `change` é nulo. Na criação, `change.previous` é nulo. O histórico acompanha a retenção da auditoria online e não consulta arquivos externos. Trocas individuais de cargo não geram versões do cargo.

As duas consultas geram `clinic.role.impact` e `clinic.role.history`. Cargo de outra clínica retorna 404 ao titular. Uma conta sem autoridade de titular recebe 403. Consulte as orientações da OWASP sobre [privilégio mínimo](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) e [auditoria de alterações de privilégios](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).

### Protocolos de pesquisa

Aplique `0021_research.sql` e as permissões do migrador. O titular tem acesso completo. Nos demais cargos, `research` aceita `none` (padrão), `read` e `write`. A leitura abrange todos os protocolos da clínica. Escrita inclui leitura. Não há vínculo com pacientes.

- `GET /research` devolve a versão mais recente de cada protocolo. Use `?protocolId=<uuid>` para o histórico, em ordem de gravação decrescente. A resposta tem `items` e `next`. Use `before=<next>` para continuar após 50 itens, preservando o filtro.
- `GET /research/reviews?asOf=2026-02-01&through=2026-03-03` consulta as versões vigentes com aprovação registrada. As datas locais são obrigatórias. A segunda pode coincidir com a primeira ou ser até 90 dias posterior. A consulta inclui os atrasos anteriores ao início. O recorte classifica a situação atual, sem reconstruir o histórico em uma data passada.
- `totals.overdue`, `totals.today` e `totals.upcoming` contam respectivamente conferências anteriores, iguais e posteriores a `asOf`, até `through` inclusive. Os totais abrangem a consulta inteira em cada página. Cada item contém `protocolId`, `id` da versão atual, `title`, `revision`, `investigator`, `reviewOn` e `timing`. O plano de dados, o parecer e a justificativa ficam fora da agenda.
- A ordem é por data e UUID de protocolo. Quando houver `next`, repita as mesmas datas e envie o valor em `after`. São até 50 itens por página. Cada chamada relê as versões atuais em lotes porque os prazos são cifrados. Reinicie a consulta após alterações concorrentes. O evento de auditoria é `clinic.research.reviews`. Datas ou cursor malformados retornam 400 e a ausência de permissão retorna 403.
- `POST /research` exige `requestId` UUID novo por ação e `occurredOn` em AAAA-MM-DD. Recebe o evento, responde com `id` e `protocolId`. Depois do cadastro inclua `previousId` igual ao último `id`. Repetir o evento com o mesmo autor e corpo recupera a resposta. Versão superada, transição incompatível ou identificador reutilizado com outro conteúdo gera 409.

| Ação | Dados adicionais |
| --- | --- |
| register | plan com title, revision, investigator, institution, purpose, dataPlan, consentPlan |
| amend | plan completo com outra revision e reason fora de plan |
| approval | committee, reference e reviewOn para conferência interna |
| rejection | committee, reference e reason |
| check | reason e reviewOn posterior à conferência |
| suspend | reason |
| close | reason e reference do relatório ou arquivamento |

No Swagger, os sete exemplos de escrita formam uma sequência fictícia completa. Substitua os UUIDs pelos identificadores reais ao integrar com a clínica.

Em `GET /research`, cada item contém a versão do plano, o evento, autor, número da versão, data da gravação, situação e, quando disponível, o parecer. As versões são cifradas e preservadas. A auditoria individual usa o UUID do protocolo. Consultas gerais geram um evento por página. Consulte o [fluxo do portal](cuidado-multiprofissional.md#protocolos-de-pesquisa-no-portal).

### Inatividade

O servidor valida a sessão após adquirir o bloqueio da clínica. A sessão vence após 15 minutos desde o login ou o último sinal de atividade aceito, com limite absoluto de oito horas. Somente `POST /session/activity` renova a inatividade. Clientes personalizados devem chamá-lo durante o uso efetivo. Consultas, gravações clínicas e atualizações automáticas da agenda não renovam a sessão. O navegador agrupa as interações em intervalos de até 30 segundos. Não envie sinais periódicos sem interação.

`GET /me` informa `idleMs` e `absoluteMs` restantes em milissegundos. O campo `sessionBinding` permite detectar uma sessão substituída inclusive quando o profissional é o mesmo. Ele não autentica uma requisição sozinho. Uma requisição que encontra a sessão vencida remove a linha e registra `clinic.session.expired` uma única vez. A limpeza no login pode remover sessões antigas sem gerar esse evento. A ausência do evento não demonstra atividade. A verificação ocorre na entrada da operação e não cancela uma transação já autorizada.

Use o valor de `next` como `before` na próxima página. Os erros incluem 400 para entrada inválida, 401 para sessão ausente ou trocada, 403 para permissão insuficiente, 404 para recurso ausente, 409 para concorrência e 429 para excesso de requisições.

A consulta `GET /audit?resourceId=...` aceita o UUID do recurso ou uma referência de migração no formato `import-` seguido de 32 caracteres hexadecimais minúsculos. Combine com `result`, `staffId` e o cursor `before`. O filtro compara a referência exata dentro da clínica. Eventos históricos sem referência continuam disponíveis na listagem geral.

### Auditoria por paciente

O titular pode combinar `GET /audit?patientId=<uuid>&staffId=<uuid>&result=success` com `resourceId`. Para avançar, conserve os filtros e use `next` em `before`. Cada resposta tem até 50 eventos da clínica atual. O campo `staffName` traz o nome atual da conta, quando disponível. Use `staffId` para distinguir homônimos. A própria consulta gera `clinic.audit.viewed` e pode aparecer na próxima pesquisa do paciente.

- `patientId` procura a pessoa vinculada à operação. `resourceId` procura a referência do recurso, como o UUID de uma revisão de relatório. A mesma operação pode corresponder aos dois filtros.
- A migração 0019 cria um índice GIN para chaves de pesquisa em `metadata.patientKeys`. Cada referência é derivada por HMAC-SHA-256 com separação por finalidade, clínica e UUID do paciente. A resposta não inclui essas chaves. Os eventos que já têm o paciente como referência direta conservam o UUID em `resourceId`. As chaves permitem correlacionar eventos e devem ser protegidas junto com a trilha. Uma troca de `CLINIC_DATA_KEY` exige planejar a continuidade dessas referências.
- As páginas de cadastros, registros, agenda, documentos, financeiro, diretório assistencial e pendências associam os pacientes efetivamente retornados. Uma página vazia não cria associação por linha. Nas atualizações com troca de paciente, a trilha conserva a associação anterior e a nova. As rotas `/patients/:id/...` também associam o alvo de uma tentativa autenticada rejeitada quando o UUID é válido. Uma tentativa não comprova que a pessoa exista na clínica.
- Não há reconstrução das páginas anteriores à atualização. Eventos antigos com referência direta ao paciente continuam pesquisáveis. A composição dos grupos não é indexada. As evoluções individuais são registradas separadamente. Contagens agregadas não geram eventos por pessoa. O filtro consulta somente eventos ainda no PostgreSQL. Consulte [as operações de arquivamento](operations.md) para períodos já retirados do banco.
- A referência funcional é o vínculo com paciente em [HL7 AuditEvent](https://www.hl7.org/fhir/auditevent.html). A API usa formato próprio. A [orientação de logging da OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) embasa a exclusão de conteúdo clínico. Proteja também os logs de acesso e evite gravar URLs com identificadores ou parâmetros de pesquisa no proxy.

## Migração clínica v3

O titular gera o código com `POST /import/code` em uma clínica vazia. O desktop envia `POST /import` com o código Bearer, via HTTPS. O portal continua aceitando v1 e v2. A v3 contém `version: 3`, todas as coleções da [cópia v2](../apps/api/src/clinic/fixtures/transfer-v2.json) e a lista obrigatória [consents](../apps/api/src/clinic/fixtures/consents-v3.json), vazia caso não haja decisões. Os testes de SQLCipher e PostgreSQL usam esses mesmos exemplos.

Cada evento contém `patientId`, `author` (login na origem), `createdAt` e `input` conforme a ação original. A conta de destino é resolvida pelo login na clínica do código.

- `summaries` inclui `version` crescente por paciente e lista. A primeira revisão tem `previousId` nulo.
- `observations` traz medidas antes das invalidações. Uma invalidação exige o mesmo paciente e autor da medida e só pode ocorrer uma vez.
- `consents` traz concessões e recusas antes das revogações. A revogação deve apontar para uma concessão do mesmo paciente, com data de decisão igual ou posterior. O autor pode ser diferente. Autoria histórica e acesso atual são independentes. O servidor acrescenta `importReference` ao conteúdo cifrado de cada decisão importada. Na consulta de consentimentos, essa referência permite localizar a migração na auditoria do titular.
- `followUps` inclui `taskId` e `version` crescente. Na transferência, `input.assigneeId` usa o login do responsável. O servidor reconstrói cada versão e valida o responsável pela conclusão. O vínculo atual é verificado novamente no uso do portal.

Os históricos ficam cifrados com o contexto da clínica de destino. Qualquer falha reverte toda a carga. O código vale 30 minutos e só permite repetir a mesma cópia após sucesso. Além das contagens da v1, a resposta traz `summaries`, `observations`, `followUps` e `openTasks` a partir da v2. A v3 devolve também `consents` com totais separados por `grant`, `decline` e `revoke`. A auditoria registra autorização, conclusão, repetição e rejeição após validação do código, sem copiar o conteúdo clínico.

## Comparecimento e faltas

Use `GET /clinic/api/reports/attendance?from=2030-02-01T03:00:00Z&to=2030-03-01T03:00:00Z`. Os limites são instantes ISO com fuso. O início do atendimento precisa ser igual ou posterior a `from` e anterior a `to`. O intervalo máximo é de 366 dias. Cada grupo em `items` traz `professionalId`, `professional`, `kind`, `status` e `count`. A resposta omite identificadores de pacientes, horários e justificativas.

O cargo precisa de leitura da agenda e dos relatórios. Com restrição a vinculados, entram apenas agendamentos do próprio profissional para pacientes com vínculo atual. A consulta gera `clinic.attendance.viewed`. A API devolve as contagens autorizadas de todo o período. A interface recalcula as taxas após filtrar por profissional ou tipo.

## Segundo fator do portal

A migração `0013_staff_mfa.sql` preserva o acesso por senha até cada usuário habilitar o segundo fator em [Segurança da conta](clinica-multipc.md#verificação-em-duas-etapas). Use HTTPS. As rotas de configuração usam POST, exigem sessão e respondem com `no-store`. Nunca registre o corpo dessas requisições ou respostas em logs, métricas ou proxies.

- `GET /me` indica `mfaEnabled`. Para `POST /login`, inclua `factor` como texto com seis dígitos ou um código de recuperação de 32 caracteres hexadecimais. Omita o campo quando desativado.
- `POST /mfa/start` exige `password` e, se já ativo, `factor`. Devolve `secret` em Base32 para cadastro manual. A nova configuração substitui a pendência anterior e expira em dez minutos. A chave ativa continua válida até a confirmação.
- `POST /mfa/confirm` recebe `code` da nova chave na sessão que iniciou a configuração. Retorna `recoveryCodes` uma única vez. Invalida os códigos antigos.
- `POST /mfa/disable` exige `password` e `factor`. A confirmação e a desativação encerram todas as sessões da conta, inclusive a atual. O uso de um código de recuperação encerra as demais sessões. Essas operações também revogam autorizações de importação pendentes da conta.

O servidor aceita o intervalo de 30 segundos atual e os dois vizinhos. Cada passo aceito impede o reuso dele e dos anteriores. Cinco falhas de segundo fator ou de reautenticação bloqueiam a verificação por cinco minutos por conta, além do limite HTTP. A auditoria registra eventos `clinic.mfa.*` sem segredos. A chave e os resumos dos códigos de recuperação ficam cifrados com contexto de clínica e usuário. Proteja a chave da aplicação separadamente dos backups.

A implementação usa a [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238#section-5.2) e as [orientações da OWASP sobre MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html). Códigos digitáveis ainda podem ser obtidos por phishing.

## Registros guiados em Medicina, Psiquiatria, Psicologia e Fonoaudiologia

Em `GET /care/templates`, os modelos guiados incluem `rules` além de `title` e `fields`. Consulte o catálogo para o perfil ativo e use os rótulos exatamente como retornados. Uma chave ausente em `rules` identifica um campo livre opcional. Para cada regra publicada, aplique os seguintes critérios.

- `required` exige valor não vazio quando o campo é aplicável.
- `options` restringe o valor às opções publicadas.
- `when.field` identifica outro campo ou a modalidade do evento (`modality`). O campo só se aplica se o valor de referência estiver em `when.values`. Omita campos inativos. A API recusa texto em campos incompatíveis com a escolha atual.

Em Medicina e Psiquiatria, use `Consulta médica` e `Retorno médico`. Selecione o estado do exame físico para determinar quais campos preencher. Em Psiquiatria também há `Avaliação psiquiátrica` e `Retorno psiquiátrico`. Esses modelos exigem registro do exame do estado mental, riscos, medidas e continuidade. Clientes antigos precisam consultar `rules` antes de enviar novos registros.

Para Psicologia, os modelos guiados são `Planejamento da avaliação psicológica`, `Avaliação psicológica` e `Devolutiva psicológica`. O campo `Etapa da avaliação` controla a síntese, as pendências, o motivo da interrupção e a devolutiva. O conteúdo de `encounters` é compartilhado com a equipe vinculada autorizada. Use o fluxo privado de relatórios para registrar a entrega ao destinatário.

Para Fisioterapia e Terapia ocupacional, consulte o catálogo ao trocar de perfil. As etapas de avaliação e plano, sessão, reavaliação e encerramento exigem a indicação de estágio. Uma sessão impedida exclui procedimentos e resposta. Não envie campos ocultos de uma escolha anterior. No Swagger de `POST /patients/{id}/encounters`, selecione o exemplo de sessão parcial ou de transferência conforme a área da conta. Use `/patients/:id/care-reports` para as minutas privadas com título da área e permissão de relatórios clínicos.

Para Psicoterapia, Psicologia, Medicina e Psiquiatria, consulte os quatro modelos guiados de psicoterapia. O exemplo `psicoterapia` no Swagger de `POST /patients/{id}/encounters` representa uma evolução remota interrompida. O campo de contato após interrupção é obrigatório nesse caso. Quando a articulação com a rede estiver pendente, informe a próxima ação, responsável e prazo e omita a síntese de comunicação realizada. O servidor rejeita com 400 campos incompatíveis preenchidos. O complemento `notes` faz parte do texto compartilhado. A prévia usa o formatador da API localmente, sem enviar o rascunho.

Para Enfermagem, o titular define `discipline` em `PUT /team/:id/profile`. Os valores são `Enfermagem (enfermeiro)`, `Enfermagem (técnico)` e `Enfermagem (auxiliar)`. O valor anterior `Enfermagem` é aceito para compatibilidade e não habilita o modelo Processo de enfermagem. Consulte novamente `GET /care/templates` após mudança da categoria. A área vem da conta autenticada, separada das permissões do cargo e dos vínculos. Cada gravação estruturada precisa corresponder ao catálogo dessa conta. O histórico preserva a identificação registrada no momento do atendimento.

No Swagger, veja os exemplos `enfermagem` e `checagem` em `POST /patients/{id}/encounters`. O segundo é compartilhado entre técnico e auxiliar. Para `Parcial`, envie o cuidado realizado e as providências. Para `Recusado` ou `Não realizado`, omita o campo de execução e descreva a ocorrência no campo de motivo. Os campos livres não conferem a categoria ou a identidade do supervisor. Não há nova rota para emissão de prescrição.

Nos modelos guiados de Odontologia, `GET /care/templates` identifica o campo especial por `widget: "odontogram"`. Quando aplicável, envie `fields.Odontograma` como texto, com uma linha por número FDI e separadores literais. O Swagger oferece o exemplo completo de dentição mista em `POST /patients/{id}/encounters`.

```text
16 | Mesial, Oclusal | Descrição fictícia
81 | Elemento inteiro | Outra descrição fictícia
```

São aceitos quadrantes 1 a 4 com elementos 1 a 8 e quadrantes 5 a 8 com elementos 1 a 5. Use `Elemento inteiro` sozinho ou combine nomes sem repetição. As opções são Mesial, Distal, Vestibular, Palatina nos superiores ou Lingual nos inferiores e Incisal nos elementos 1 a 3 ou Oclusal nos demais. Cada descrição tem até 500 caracteres sem barra vertical ou quebra de linha. O campo inteiro tem até 10.000 caracteres. O serviço rejeita números duplicados e faces incompatíveis. Se o local for apenas região bucal, omita o odontograma. O histórico permanece em `data.encounter.fields.Odontograma` e no texto legível. Os registros anteriores de texto livre não são convertidos.

Para abrir o contexto de um adendo, use o valor de `data.amendmentOf` como `entryId` na rota do mesmo paciente e do mesmo histórico. A resposta contém um único registro. Repita enquanto houver referência anterior e interrompa em caso de identificador repetido. O servidor verifica acesso em cada solicitação. Em caso de 403, descarte a visualização. Em caso de 404, informe que a referência está indisponível e mantenha a separação dos históricos. Cada leitura bem-sucedida gera `clinic.encounter.viewed` ou `clinic.restricted.viewed`, com identificador do registro e associação à trilha do paciente, sem incluir o texto da anotação.

A consulta por dente usa as páginas já autorizadas de `GET /patients/:id/encounters`. Para continuar, passe `next` no parâmetro `before` mantendo o mesmo paciente. O painel agrupa os elementos em memória e vincula os adendos por `data.amendmentOf`, inclusive quando o documento original aparece em página posterior. A seleção do dente não é um parâmetro enviado ao servidor. As leituras são auditadas por página, sem um evento específico para a escolha do dente. Se uma página de continuação do prontuário ficar vazia, o portal limpa a visualização e retorna à seleção de paciente. Essa verificação acontece durante a consulta e não apaga cópias fora da aplicação.

Exemplo de sessão impedida em `POST /patients/:id/encounters`

```json
{
  "requestId": "54134a76-74b4-4746-81af-be3471dbc622",
  "template": "Terapia fonoaudiológica",
  "occurredAt": "2025-08-05T09:00:00-03:00",
  "modality": "Remoto",
  "fields": {
    "Plataforma utilizada": "Canal de teste",
    "Condições do paciente e acompanhante": "Sem avaliação por falha de conexão",
    "Execução da sessão": "Impedida",
    "Impedimentos e providências": "Sem áudio após tentativa de reconexão",
    "Reavaliação ou continuidade": "Retorno combinado com a família"
  }
}
```

A API retorna 400 para modelo de outra área, campo desconhecido, opção inválida, requisito ausente ou conteúdo incompatível. O portal grava a estrutura e o texto no prontuário compartilhado. O desktop valida no formulário e salva o texto legível. A entrada livre continua disponível. A validação desses modelos não cobre textos livres. Ao atualizar clientes que já enviavam avaliação ou terapia, consulte as novas regras antes de gravar. Os registros históricos permanecem legíveis.

## Exemplo de consulta de nutrição

Com o perfil Nutrição, consulte os campos em `GET /care/templates` e envie a `POST /patients/:id/encounters` um corpo como o seguinte. Gere um novo UUID por operação e reutilize o mesmo apenas para repetir o mesmo envio.

```json
{
  "requestId": "236be9d0-4ac0-48a6-87ca-abf67a9beaca",
  "occurredAt": "2026-12-10T14:00:00-03:00",
  "modality": "Presencial",
  "template": "Plano alimentar",
  "fields": {
    "Metas pactuadas e revisão": "Exemplo fictício para homologação"
  }
}
```

O servidor salva o conteúdo estruturado em `data.encounter`, o texto legível em `data.body` e a identificação disponível em `data.author`. O desktop mantém o texto legível no formato local. Para corrigir, crie uma entrada em `POST /entries/records` com `data.patientId`, `data.amendmentOf` e `data.body`. A rota livre permanece disponível para evolução e importação de textos. Os modelos organizam o registro e não certificam se a avaliação está completa.

## Versões dos relatórios clínicos

O portal exige vínculo ativo e leitura de pacientes, prontuários e relatórios clínicos (careReports). Criar, revisar, pedir impressão e registrar entrega exigem escrita em prontuários e careReports. Cargos sem careReports têm acesso negado. A área é independente das contagens administrativas e dos documentos gerais.

Use um requestId UUID novo por evento. Repetir o evento idêntico devolve o mesmo identificador. Reutilizar o UUID com outra entrada ou atuar sobre versão superada produz 409. O servidor vincula o conteúdo à pessoa, ao autor e à clínica. O texto, o destinatário e o comprovante ficam no conteúdo cifrado. Os registros de auditoria usam o prefixo clinic.report.

1. Para preparar, envie action igual a draft e o objeto draft com title, requester, recipient, purpose, place e body. O título corresponde a um modelo de relatório, laudo, parecer ou encaminhamento da área. O texto precisa ter de 20 a 30.000 caracteres. Para substituir uma minuta ou revisão, envie também previousId com o identificador do último evento.
2. Para revisar, envie action igual a review, previousId da minuta vigente e confirmed igual a true. A revisão conserva o conteúdo e o número da versão. Para imprimir, use o identificador da revisão. Mudanças de identificação do autor ou paciente exigem nova versão antes de revisão ou impressão.
3. Para registrar uma entrega já feita, envie action igual a deliver, confirmed igual a true, previousId da revisão e delivery com receivedBy, authority, channel, deliveredAt, reference e feedback. Os canais são Presencial, Canal eletrônico seguro ou Outro meio autorizado. Use uma data ISO com fuso entre a revisão e o momento atual. A entrega encerra a sequência. Em caso de correção posterior, crie novo documento e referencie o anterior.
4. Consulte o histórico de eventos para distinguir uma solicitação de impressão da entrega. Nem o pedido de impressão nem o registro de entrega validam uma assinatura externa. A referência aponta para a via assinada e o comprovante guardados pela clínica.

### Relatório médico circunstanciado

Em `POST /patients/:id/care-reports`, o título `Relatório médico circunstanciado` exige o perfil Medicina ou Psiquiatria, identificação no formato CRM-UF número e o objeto `draft.medical`. Use `draft.body` para a evolução. Exemplo de `medical` sem diagnóstico

```json
{
  "identityChecked": true,
  "cpf": null,
  "rqe": null,
  "contact": "contato@example.test",
  "address": "Endereço profissional de teste",
  "startedOn": "2025-01-01",
  "therapy": "Terapêutica fictícia",
  "prognosis": "Prognóstico fictício",
  "diagnosis": null
}
```

Confirme a identificação antes de marcar `identityChecked`. Quando houver, envie `cpf` com 11 dígitos e `rqe` como texto. O formato do CPF não comprova identidade. Para incluir o diagnóstico, registre primeiro uma decisão em `POST /patients/:id/consents` com `purpose: "diagnosis"`, `recipient` idêntico a `draft.recipient` e `scope` idêntico a `draft.purpose`. Use uma linha por campo com até 180 e 500 caracteres, respectivamente. Após conferir a autorização, use o ID da concessão em `medical.diagnosis`

```json
{
  "text": "Diagnóstico de teste",
  "consentId": "20e587d1-70f9-412f-8462-d2fd2ae7db8d",
  "confirmed": true
}
```

A validação considera a última decisão específica por data da decisão, data de registro e ID, em ordem decrescente. O dia de referência é UTC−03, com vencimento inclusivo. Uma decisão genérica de compartilhamento é insuficiente. ID divergente, recusa mais recente, concessão revogada ou fora de vigência geram 409 ao criar, revisar ou pedir impressão. A referência do termo permanece fora da minuta impressa. Versões anteriores sem `medical` ficam disponíveis no histórico e exigem nova versão para revisão ou impressão. O fluxo de entrega documenta uma ação externa já realizada.

### Relatório e laudo psicológicos

Em `POST /patients/:id/care-reports`, use `draft.validity` em `Relatório psicológico` e `Laudo psicológico`. O valor é uma linha de 2 a 500 caracteres escrita pelo profissional. A aplicação o inclui no último parágrafo da minuta. Versões antigas sem o campo permanecem consultáveis. Revisão e impressão dessas versões retornam 409 até a criação de nova versão com validade.

Para esses dois títulos, a ação `deliver` exige também `delivery.interview`. Envie uma das formas abaixo, inclusive ao registrar a entrega externa de uma revisão antiga.

```json
{
  "status": "held",
  "occurredAt": "2025-08-05T09:00:00-03:00",
  "participants": "Responsável legal"
}
```

```json
{
  "status": "prevented",
  "reason": "Impedimento e providências descritos pelo profissional."
}
```

Use data ISO com fuso até o horário de entrega, participantes em uma linha de 2 a 300 caracteres ou justificativa de 10 a 2.000 caracteres. Os dois formatos são mutuamente exclusivos. Os demais títulos não aceitam `draft.validity` nem `delivery.interview`. Ao repetir uma entrega, mantenha o mesmo UUID e corpo, incluindo as datas. As entrevistas pertencem à versão entregue e são consultadas pelo autor em `GET /patients/:id/care-reports`.

### Nutrição

O perfil Nutrição dispõe de `Relatório nutricional` e `Plano alimentar` no fluxo de versões de `/patients/:id/care-reports`. O primeiro usa os campos comuns. O segundo exige ainda região e número do CRN na identificação cadastrada e o objeto `draft.nutrition`, recusado nos demais modelos. Exemplo sintético de criação

```json
{
  "requestId": "1b0c1d59-4bb0-492b-9fc0-882621ecaef6",
  "action": "draft",
  "draft": {
    "title": "Plano alimentar",
    "requester": "Pessoa atendida",
    "recipient": "Pessoa atendida",
    "purpose": "Acompanhamento nutricional",
    "place": "Local de teste",
    "body": "Orientações fictícias e data de reavaliação.",
    "nutrition": {
      "date": "2025-05-24",
      "time": "09:15",
      "energy": "Valor de teste com unidade",
      "consistency": "Via e consistência de teste",
      "macros": "Composição fictícia",
      "micros": "Micronutrientes fictícios",
      "distribution": "Fracionamento fictício",
      "meals": [
        {
          "name": "Refeição de teste",
          "schedule": "08:00",
          "portions": "Itens e medidas fictícias",
          "alternatives": "Alternativa fictícia"
        }
      ]
    }
  }
}
```

Use data civil e horário local em `HH:mm`. A lista ordenada aceita de 1 a 16 refeições. Somente `alternatives` é opcional em cada refeição. O conteúdo segue a mesma proteção, revisão, impressão e auditoria das demais minutas. O cadastro do CRN não é consultado externamente.

## Resumo de alergias e medicamentos

A migração `0014_care_summary.sql` adiciona revisões imutáveis por paciente e lista. É preciso vínculo ativo e leitura de pacientes e prontuários. Gravar exige escrita em prontuários. O histórico tem as mesmas permissões de leitura.

- `GET /patients/:id/care-summary?kind=allergies` ou `kind=medications` traz a revisão mais recente em `entry`, com ID, versão, autor, data e `previousId`. O valor nulo de `entry` significa que a equipe ainda não revisou a lista nesta base. Para consultar uma versão anterior, acrescente `&id=` com o UUID retornado em `previousId`.
- `GET /patients/:id/care-summary/comparison?kind=medications` aceita também `kind=allergies` e o `id` opcional da revisão de destino. Retorna `entry`, a antecessora direta `previous` e `changes`. Sem histórico anterior, os dois últimos são nulos. Os índices começam em zero. Por exemplo, `{"added":[1],"removed":[0],"unchanged":1,"statusChanged":false}` indica que o primeiro item anterior saiu, o segundo da nova lista entrou e um se manteve. O acesso exige leitura de prontuários e vínculo. A auditoria registra as consultas e `clinic.summary.compared` sem copiar os itens.
- `POST /patients/:id/care-summary` recebe a lista completa, com `kind`, `status`, `items`, `source` (2 a 240 caracteres), `review` (2 a 1500), `requestId` UUID novo e `previousId` igual ao último ID dessa lista ou nulo na primeira revisão. Reenvie o mesmo corpo em caso de perda da resposta. Em 409 releia a lista antes de rever a alteração.
- Use `unknown` para informação desconhecida ou `none` para ausência segundo a fonte. Ambos exigem lista vazia. Use `reported` com 1 a 60 itens.
- Cada alergia contém `substance`, `reaction`, `when` (até 240 caracteres cada), `severity` (unknown, mild, moderate ou severe) e `certainty` (suspected ou confirmed). Cada medicamento contém `name` (até 240), `regimen` (até 500) e `use` (current ou uncertain).

O conteúdo fica cifrado. A trilha registra consultas, revisões e reenvios sem copiar o texto clínico. O contrato é próprio do Healthly.

## Atendimentos em grupo

A migração 0017 cria o histórico coletivo imutável. O papel da aplicação recebe apenas SELECT e INSERT na tabela. A API exige leitura de pacientes, acesso ao prontuário e vínculo ativo com todos os participantes, inclusive em reenvios. A consulta coletiva é exclusiva do autor.

- `POST /care/groups` exige escrita de prontuário e retorna `id` e `count`. Use um UUID novo por sessão. Repita exatamente o corpo em caso de perda da resposta. O mesmo identificador com conteúdo diferente gera conflito. A operação cria uma sessão coletiva e uma entrada independente por prontuário. Uma falha reverte a operação completa.
- `GET /care/groups` retorna até 20 sessões acessíveis por página, da mais recente por data de registro à mais antiga. Passe `next` em `before` para avançar. O campo `members` contém `patientId` e `recordId`. Consulte a evolução pelo prontuário individual com as permissões correspondentes.
- A auditoria registra criação, consulta e reenvio sem copiar títulos, listas de participantes ou textos clínicos.

Exemplo fictício com dois participantes

```json
{
  "requestId": "cde44448-6377-485d-9957-ad97226424ee",
  "series": "Oficina de convivência A",
  "heldOn": "2025-02-03",
  "duration": 50,
  "objective": "Trabalhar a participação em atividades coletivas",
  "intervention": "Atividade de escuta com alternância de turnos",
  "plan": "Retomar as estratégias no próximo encontro",
  "participants": [
    {"patientId": "44fc2756-06dd-4099-9629-6deff2218c94", "note": "Realizou a atividade com apoio."},
    {"patientId": "cd669180-59ab-459d-88b9-88cacc8f92ef", "note": "Relatou as estratégias que utilizou."}
  ]
}
```

### Adendos coletivos

A migração 0018 cria uma tabela com permissão de leitura e inserção para a aplicação. A lista de sessões informa em `revision` o número do último adendo, ou zero. A autoria e os vínculos são conferidos novamente a cada chamada, inclusive na repetição de um envio.

- `GET /care/groups/:id/amendments` devolve até 20 adendos em ordem decrescente de versão. Cada item contém `id`, `version`, `createdAt`, `author`, `reason` e `body`. Passe o valor numérico de `next` em `before` para buscar versões anteriores. Pare quando vier `null`.
- `POST /care/groups/:id/amendments` exige escrita e retorna `id` e `version`. Envie o último número conferido em `expectedVersion`, motivo de 2 a 500 caracteres e texto de 10 a 6000. Exemplo fictício

```json
{
  "requestId": "a195897e-3c4f-431f-a93b-5c63d770fdde",
  "expectedVersion": 0,
  "reason": "Correção da duração",
  "body": "A atividade coletiva durou 45 minutos."
}
```

Se perder a resposta, repita o mesmo corpo. Uma versão desatualizada ou UUID reutilizado com conteúdo diferente gera HTTP 409. Releia o histórico antes de decidir se ainda cabe um novo envio. A API cifra motivo, conteúdo e nome do autor. A auditoria registra consulta, gravação e repetição com o identificador da sessão coletiva. O adendo não altera a composição do grupo nem as entradas individuais.

## Consentimentos

A migração 0015 cria o histórico imutável no PostgreSQL. O usuário da aplicação recebe SELECT e INSERT. O corpo cifrado inclui o autor e a referência à evidência. Os eventos de auditoria registram operação e identificadores sem o conteúdo da decisão. O acesso exige vínculo clínico, leitura de pacientes e permissão de prontuário correspondente.

- `GET /patients/:id/consents` retorna até 50 eventos em `items`, do mais recente ao mais antigo. Passe `next` em `before` até acabar. Relacione `revokes` com o `id` da concessão, inclusive entre páginas. Uma recusa é independente.
- `POST /patients/:id/consents` recebe uma decisão por vez. Use um UUID novo por decisão e repita o mesmo corpo se a resposta se perder. Exemplo sintético de concessão e respectiva revogação em requisições separadas

```json
{
  "requestId": "c3160b65-1b21-4f40-98cb-9c582b2dbdac",
  "action": "grant",
  "purpose": "sharing",
  "scope": "Envio do laudo inicial",
  "recipient": "Serviço de referência",
  "representative": { "name": "Pessoa exemplo", "authority": "Tutela conferida" },
  "decidedOn": "2025-01-10",
  "expiresOn": "2025-02-10",
  "evidence": "Termo 42 v2"
}
```

```json
{
  "requestId": "89680ce5-7705-4205-909d-e443acc3a791",
  "action": "revoke",
  "revokes": "c3160b65-1b21-4f40-98cb-9c582b2dbdac",
  "representative": null,
  "decidedOn": "2025-01-20",
  "evidence": "Protocolo de atendimento 87"
}
```

Use `representative: null` quando o próprio paciente decidir. Finalidades disponíveis em `purpose` incluem `care`, `telehealth`, `sharing`, `diagnosis`, `recording`, `research` e `other`. Fora de `sharing` e `diagnosis`, use uma string vazia quando não houver destinatário. Para concessão sem prazo ou recusa (`decline`), use `expiresOn: null`. Uma revogação só pode referenciar uma concessão do mesmo paciente uma única vez. Em conflito 409, consulte o histórico antes de tentar novamente.

## Medidas de acompanhamento

As rotas exigem vínculo ativo com o paciente, leitura de pacientes e acesso ao prontuário. Para registrar ou invalidar uma medida, o cargo precisa de escrita em prontuários.

- `GET /patients/:id/observations` retorna `items` em ordem de registro decrescente, até 50 eventos, com autor, `own`, `id` e `createdAt`. Enquanto houver `next`, envie seu valor em `before`. Reúna as páginas e descarte do cálculo todos os IDs citados em `voids` antes de ordenar por `observedOn`.
- `GET /patients/:id/observations/comparison?first=<uuid>&last=<uuid>` exige os dois IDs. A resposta devolve `first`, `last`, `delta` e `unit`. De 60 para 59,5 kg, por exemplo, `delta` será a string `"-0.5"`. O cálculo usa a data da medida, exige datas crescentes, preserva até seis casas decimais e não converte unidades. O servidor compara indicador, método e unidade literalmente. Par incompatível retorna 400. Medida ausente, de outro paciente ou invalidada retorna 404 após a checagem de acesso. A comparação gera o evento `clinic.observation.compared` associado ao paciente.
- `POST /patients/:id/observations` recebe um UUID novo em `requestId` por evento. Reenvie o mesmo corpo e UUID em caso de perda da resposta. O exemplo usa dados fictícios.

```json
{
  "requestId": "e9835c35-e00b-4204-803c-0bd40eeefe73",
  "action": "measure",
  "indicator": "Massa corporal",
  "method": "Balança da sala 2",
  "unit": "kg",
  "observedOn": "2025-05-12",
  "value": "65.40",
  "context": ""
}
```

Envie `value` como texto decimal com ponto, até nove dígitos inteiros e seis casas, sem expoente. Use `context` vazio quando não houver observação. Para invalidar, envie apenas `action` igual a `void`, novo `requestId`, `voids` com o ID da medida e `reason` com a justificativa. Somente o autor pode invalidar, uma vez. A medida e a justificativa permanecem no histórico cifrado. A auditoria registra ações e identificadores sem copiar valores ou texto livre.

## Pendências da equipe

É preciso ter vínculo com o paciente e leitura de pacientes e prontuários. Para editar, assumir uma pendência ou listar possíveis responsáveis, o cargo precisa de escrita em prontuários.

- `GET /care/follow-ups` devolve `items` e `next`. A lista padrão traz pendências abertas dos pacientes vinculados, por prazo e ID, até 50 por página. Use `state=closed` para encerradas, `mine=true` para filtrar pelo responsável, `patientId` para limitar a um paciente e `after` com o valor de `next` para avançar.
- Use `dueFrom` e `dueTo` no formato AAAA-MM-DD, juntos ou separados. O intervalo inclui as datas extremas e se refere ao vencimento da versão atual. Para consultar pendências abertas que precisam de reatribuição, use por exemplo `GET /care/follow-ups?dueTo=2030-03-08&unavailable=true`. O campo `available` indica se o responsável ainda tem vínculo, conta habilitada e permissões para atualizar o caso.
- Mantenha os mesmos filtros ao avançar com `after`. O servidor filtra antes de paginar. Um intervalo invertido, `unavailable=true` com `state=closed` ou o envio desses filtros junto com `taskId` retorna 400. Para ler todas as versões de uma tarefa use apenas `patientId`, `taskId` e, se necessário, `after`.
- Para consultar todas as versões, envie `patientId` e `taskId` juntos. Os filtros de situação e responsável não se aplicam ao histórico. Ordene as páginas reunidas por `version`, pois o prazo pode mudar.
- `GET /patients/:id/follow-up-team` lista responsáveis elegíveis.
- `POST /patients/:id/follow-ups` registra um evento. Envie `requestId` UUID novo por operação. Reenvie o mesmo corpo com o mesmo UUID em caso de resposta perdida.

| action | Demais campos obrigatórios |
| --- | --- |
| create | kind (goal, referral, exam, return, feedback, review ou other), description, assigneeId, dueDate (AAAA-MM-DD) |
| assess | previousId, assessment, progress e dueDate da próxima reavaliação |
| receive | previousId, progress e result com source, reference e receivedOn |
| correct | Mesmos campos de receive, com o motivo da retificação em progress |
| review | previousId, progress com a avaliação e conduta e reviewedOn |
| attempt | previousId, progress com o próximo passo e attempt com attemptedOn, channel, reason e nextOn |
| accept | previousId, progress com o próximo passo. Exclusivo do responsável atual de encaminhamento estruturado |
| update | previousId, progress, assigneeId, dueDate |
| done | previousId, progress com o resultado |
| cancelled | previousId, progress com a justificativa |

### Metas terapêuticas

Em `POST /patients/:id/follow-ups`, use `action: "create"` e `kind: "goal"`. Inclua o objetivo em `description` e um objeto `goal` com `agreedOn`, `priority`, `indicator`, `baseline`, `target` e `actions`. A data de pactuação não pode ser posterior ao prazo inicial.

Para reavaliar, o responsável envia `action: "assess"`. Em `assessment`, informe `assessedOn`, `observed` e `outcome` com um dos valores `progressing`, `stable` ou `regressed`. Registre os próximos passos em `progress` e a próxima revisão em `dueDate`. A avaliação deve respeitar a ordem cronológica. O prazo não pode anteceder a última avaliação.

Para encerrar, o responsável usa `action: "done"` com `assessment` e `progress`. Os desfechos finais são `achieved`, `partial` e `unmet`. O cancelamento justificado mantém o último resultado registrado. Cada versão devolve o plano original e, após avaliação, `assessment`, `reviewer`, `nextSteps` e `reviewCount`. Ações de atualização ou reatribuição não incrementam a contagem de avaliações.

Consulte os [quatro eventos de exemplo](../apps/api/src/clinic/fixtures/goal-v3.json) usados na migração v3. Nos pedidos normais substitua o login de `assigneeId` pelo UUID do profissional. A consulta histórica usa `GET /care/follow-ups?patientId=...&taskId=...`.

### Exames

No mesmo endpoint, crie uma pendência de `kind: "exam"` com `requestedOn`, descrição, responsável e prazo. O responsável atual registra `receive`, depois `review` e finalmente `done` com `communication` contendo `recipient`, `channel` e `communicatedOn`. Para laudo retificado ainda em aberto, use `correct` depois de `receive`. A versão atual perde a revisão anterior e exige nova revisão. As datas de cada etapa devem ser iguais ou posteriores à etapa anterior, em AAAA-MM-DD.

A listagem retorna um objeto `exam` com solicitação, resultado, revisão e comunicação conforme a etapa. O campo `progress` guarda a anotação do evento. A criação não recebe dados de etapas futuras. O histórico preserva o laudo anterior por sua referência e a conduta de cada revisão. A cópia v3 inclui os eventos em `followUps`. Consulte o [exemplo de sete eventos usado nos testes locais e do portal](../apps/api/src/clinic/fixtures/exam-v3.json). Exames antigos sem `requestedOn` seguem o fluxo simples.

#### Contato sem comunicação do resultado

Depois da revisão e antes do encerramento, o responsável pode registrar várias tentativas pelo mesmo `POST /patients/:id/follow-ups`. Cada tentativa precisa de um novo `requestId` e do `previousId` da versão atual. Para repetir a mesma operação após perda da resposta, reenvie o corpo original.

```json
{
  "action": "attempt",
  "requestId": "20000000-0000-4000-8000-000000000099",
  "previousId": "20000000-0000-4000-8000-000000000020",
  "attempt": {
    "attemptedOn": "2025-01-01",
    "channel": "Telefone",
    "reason": "unanswered",
    "escalatedTo": "Equipe de referência",
    "nextOn": "2025-01-02"
  },
  "progress": "Repetir contato pelo canal combinado"
}
```

O motivo aceita `unanswered` (sem resposta), `invalid` (contato desatualizado), `unconfirmed` (identidade não confirmada) ou `other`. Omita `escalatedTo` quando a equipe não tiver sido acionada. A tentativa deve ser igual ou posterior à revisão e à última tentativa. A próxima data não pode anteceder a tentativa. O prazo da pendência permanece independente. Após uma retificação, consulte o histórico para recuperar as tentativas do laudo anterior.

`GET /care/follow-ups` inclui em `exam` os campos `attempt`, `attemptCount`, `attemptedBy` e `nextStep` da versão vigente. O servidor registra `clinic.followup.attempt` na auditoria sem o conteúdo do contato. Na cópia v3, atualize primeiro o servidor de destino para reconhecer a ação.

### Encaminhamentos

Para criar um encaminhamento, use `kind: "referral"` e inclua `destination` com 2 a 200 caracteres. Use `description` para o motivo e a questão clínica. Os outros tipos rejeitam `destination`. A ação `accept` cria uma nova versão aberta com `accepted: true`. Uma reatribuição zera o aceite. Apenas o responsável que aceitou pode concluir o encaminhamento. A ação `done` exige `reply` nesses casos. Exemplo fictício

```json
{
  "action": "done",
  "requestId": "b385bb01-ef73-4c5f-b16b-e0d79a449eab",
  "previousId": "01c45849-2df6-4524-a5a3-f777b36e5996",
  "progress": "Resposta recebida e discutida com a equipe",
  "reply": {
    "source": "Serviço de referência",
    "receivedOn": "2025-01-02",
    "continuity": "Equipe de origem combinará o retorno"
  }
}
```

A lista e o histórico devolvem destino, aceite e resposta quando aplicáveis. Para o painel, consulte os dois estados até o fim da paginação e mantenha a maior versão por `taskId`. A cópia v3 preserva os [eventos de encaminhamento](../apps/api/src/clinic/fixtures/referral-v3.json) dentro de `followUps`. Encaminhamentos antigos sem destino estruturado admitem conclusão simples. Atualize o portal antes de enviar uma cópia do novo desktop.

Use em `previousId` o ID do último evento aberto. Em conflito, releia a pendência antes de registrar outra alteração. Só o responsável pode concluir. Profissionais vinculados com escrita podem reatribuir ou cancelar. O encerramento é definitivo. A trilha registra consultas e ações sem copiar o texto livre. O histórico contém o conteúdo clínico e segue as permissões do prontuário.

## Segurança e operação

O portal cifra o conteúdo dos registros na aplicação. Metadados de operação, vínculo, horários e identificação da equipe permanecem consultáveis no PostgreSQL. O processo da API pode decifrar conteúdo. Proteja o servidor, a chave CLINIC_DATA_KEY e os backups separadamente. Configure [papéis e arquivo de auditoria](operations.md). A conta de execução não deve ser dona do banco. A proteção por trigger se aplica a UPDATE e DELETE, sem proteger contra o administrador de banco.

A trilha do portal contém ações, horário, identificadores e resultado. Inclui login, ativação bem-sucedida, encerramento, gestão de equipe, vínculos, consultas de dados, gravações, relatórios e a própria consulta da trilha. Uma listagem gera evento por requisição, sem enumerar cada linha. Falhas na operação autenticada são gravadas depois do rollback. Tentativas de login em clínica conhecida podem gerar evento sem usuário confirmado. Bloqueios anteriores à autenticação, como limite de taxa, não são atribuídos a uma clínica pelo cookie não verificado. A trilha em banco não é uma assinatura digital.

### Histórico restrito

O servidor vincula o conteúdo cifrado à clínica, ao autor, ao paciente e ao identificador da anotação. O módulo não aceita autoria fornecida pelo cliente. Adendos usam a mesma rota e retornam um novo identificador. A API rejeita alterações com requestId repetido e dados diferentes. A consulta geral de prontuários não inclui esta tabela. A trilha clinic.restricted registra acesso, inclusão, adendo e repetição sem o texto da anotação. Consulte [o fluxo de custódia e os limites de uso](cuidado-multiprofissional.md).

## Atualização da marca

- Em uma instalação nova siga [VPS](vps-clinica.md). Em instalação existente, ensaie em cópia restaurada, preserve banco, chaves e volumes e confira o nome do projeto Compose antes de subir a nova versão. O nome padrão passou a healthly-api. Evite iniciar um segundo conjunto de serviços sobre os mesmos dados.
- Atualize os prefixos de ambiente para HEALTHLY_, os caminhos das unidades systemd e o repositório da imagem. Verifique o proxy, os destinos de backup e o monitoramento. Não regenere a chave da clínica. Publique o portal com a API e atualize o desktop antes de importar. Faça login novamente após a troca de cookie e emissor.
- A migração 0007 adiciona o perfil sem preencher credenciais antigas. A 0008 protege a revisão dos registros. A 0009 separa as anotações restritas e permite apenas consulta e inclusão ao papel de execução provisionado pelo migrador. A 0010 cria o histórico de relatórios clínicos. A 0011 adiciona as pendências da equipe e a 0012 cria o histórico de medidas. Preencha os perfis, atribua careReports nos cargos autorizados e confira os vínculos antes de liberar a equipe.
- Os identificadores instalados, bases privadas, chaves de armazenamento, derivação criptográfica e assinatura de lotes da versão anterior continuam compatíveis. As novas exportações usam Documentos/Healthly. O verificador aceita arquivos anteriores de auditoria. Preserve o histórico antigo conforme a política da clínica.

## Convites de confirmação de horário

Em **Agenda**, a equipe com edição pode gerar um link para um horário futuro em situação agendada. A emissão cria uma credencial de posse. Qualquer pessoa com o link pode ver os horários e confirmar. Confira o destinatário em um canal autorizado pela clínica e revogue o convite se houver envio incorreto. O link não dá acesso ao cadastro, a outros horários ou ao prontuário. O Healthly não envia a mensagem automaticamente.

1. A equipe chama `POST /clinic/api/schedule/{id}/invitation` com sessão e `{"action":"issue","version":1}`. Use a versão atual lida da agenda. A resposta traz a próxima versão, o convite opaco e a expiração em UTC. O prazo é de 24 horas ou até o início da consulta, o que ocorrer primeiro.
2. O portal prepara `/clinic/reserva#CONVITE`. O fragmento é removido da barra de endereço quando a página abre. Não envie o convite em parâmetros de consulta, métricas ou logs. A página usa `POST /clinic/api/reservation` sem cookie, com `{"action":"view","invitation":"CONVITE"}`. O retorno contém `startsAt`, `endsAt`, `confirmed` e, quando disponíveis, `alternatives` com os intervalos oferecidos. A tela exibe o fuso horário do dispositivo.
3. O botão **Confirmar presença** chama o mesmo endpoint com `action` igual a `confirm`. O servidor serializa a alteração com as demais escritas da clínica, confirma a versão atual e registra o evento associado ao paciente. A ação representa o uso do convite e não comprova identidade pessoal. Após perda da resposta, confira a agenda antes de repetir.
4. A equipe pode revogar com `{"action":"revoke","version":2}` no primeiro endpoint. Editar, revogar, confirmar ou emitir outro convite avança a versão. Convites anteriores passam a retornar 404. A emissão com versão desatualizada retorna 409. Recarregue a agenda antes de tentar de novo.

Ambos os endpoints exigem `X-Healthly-Clinic: 1`. A consulta e a confirmação revalidam clínica, profissional, emissor e escopo de agenda. Os eventos de sucesso são `clinic.invitation.issue`, `revoke`, `view` e `confirm` sob o mesmo prefixo. Na emissão, a equipe pode abrir **Oferecer outros horários** e informar até três inícios em `alternatives`. A duração e o profissional são preservados. Os horários extras permanecem livres para outras reservas. Para mudar o horário, envie em `choice` o valor exato de `startsAt` da alternativa retornada. Sem `choice`, a confirmação mantém o horário original. Se a alternativa ficar ocupada, o servidor devolve 409, preserva a reserva e a página recarrega as opções. A clínica continua responsável por cancelamentos.

## Lembrete com revisão pelo atendente

O padrão de lembretes em **Pacientes** é **Não enviar**. Após conferir a autorização do destinatário, informe o telefone em formato internacional com sinal de mais e selecione WhatsApp. Para trocar um número autorizado, salve o novo número com lembretes desativados e registre a nova autorização separadamente. O campo registra uma preferência. Mantenha a evidência da autorização no processo da clínica.

Na agenda, **Preparar lembrete** chama `POST /clinic/api/schedule/{id}/reminder` com `{"version":1}` para horários futuros agendados ou confirmados. O servidor verifica edição de agenda, leitura de pacientes, vínculo quando exigido, versão, cadastro ativo e preferência atual. Ele devolve o telefone e um texto sem identificação clínica, nome, horário ou convite e grava `clinic.reminder.prepared`. A prévia deve ser descartada se o cadastro mudar.

O atendente verifica o número e pode abrir uma conversa externa. Nesse momento o WhatsApp recebe o destinatário e o texto. O envio depende de uma ação no WhatsApp. A trilha registra preparação, sem comprovante de entrega. Não use a prévia como fila automática.

## Teleconsulta por Google Meet

A funcionalidade inicia desabilitada. Configure `TELEHEALTH_ORIGIN` no ambiente da API com o valor exato `https://meet.google.com`, sem barra final. Reinicie a API.

1. Use **Criar sala no Google Meet** e copie o link de uma sala exclusiva. Consulte o [guia do Google Meet](https://support.google.com/meet/answer/9303069?hl=pt-BR). Habilite admissão pelo profissional e confirme a identidade de quem entra. Use um endereço sem usuário, senha, parâmetros ou fragmento. Não inclua dados pessoais no caminho.
2. Em **Agenda**, abra **Teleconsulta** em um horário confirmado em andamento ou com início em menos de 24 horas. Informe a URL e gere um convite. O endpoint de convite aceita `{"action":"video","version":2,"room":"https://meet.google.com/abc-defg-hij"}`. O convite cifrado expira no fim da consulta ou em 24 horas, o que ocorrer antes.
3. Compartilhe o link privado pelo canal acordado. A página mostra a hora de liberação e permite verificar de novo. A API libera a URL a partir de 15 minutos antes do início. O paciente decide se abre a plataforma externa.
4. Revogue o convite na agenda se necessário. A revogação bloqueia consultas futuras ao Healthly. Para bloquear uma URL já revelada ou encerrar uma sessão ativa, feche a sala também no provedor.

A auditoria diferencia espera e liberação da URL pelos eventos `clinic.video.waiting` e `clinic.video.disclosed`. Esses eventos não comprovam comparecimento. O Healthly não cria, hospeda ou grava a chamada. Registre o atendimento e o consentimento no fluxo clínico aplicável. A equipe deve revisar o processo conforme a [Lei 14.510/2022](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2022/lei/l14510.htm) e as regras de sua profissão antes do piloto. Consulte também as [orientações da OWASP sobre destinos externos](https://cheatsheetseries.owasp.org/cheatsheets/Unvalidated_Redirects_and_Forwards_Cheat_Sheet.html).
