# Healthly para atendimento ambulatorial no Brasil

Referências consultadas em dezembro de 2026. A unidade de trabalho é a pessoa atendida por uma equipe vinculada. O recorte é a clínica ambulatorial. Hospital, centro cirúrgico, laboratório de produção, farmácia de dispensação e pronto-socorro exigem fluxos adicionais.

## Implantação por clínica

1. O titular cria cargos em **Equipe e cargos**. Para recepção, libere cadastro e agenda conforme a função. Separe cobrança, documentos e prontuários. Para um profissional, conceda leitura de pacientes, escrita em prontuários e o escopo de vinculados. Revise a permissão de documentos separadamente. O titular pode administrar os vínculos e se vincular. A clínica deve revisar esses atos.
2. Convide cada pessoa com conta individual. Em **Identificação profissional**, registre área, conselho, UF, número e especialidade aplicável. Confira habilitação e supervisão fora do sistema. O cargo concede acesso e a área filtra modelos. Psicoterapia descreve a atividade e não comprova a formação de origem.
3. Em **Pacientes**, cadastre nome social, nascimento e responsável quando aplicável. Use **Vínculos clínicos** no portal ou **Equipe de cuidado** no desktop. Confirme identidade por mais de um dado, principalmente em homônimos. No desktop, crie um usuário clínico na área adequada. As contas clínicas locais antigas usam os modelos de psicologia por padrão. O proprietário pode restringir o perfil de origem com um [cargo local personalizado](#cargos-no-desktop-offline).
4. Abra **Prontuários**, escolha o paciente e o modelo. Registre data do evento, modalidade, achados, decisões e retorno. A data de gravação é independente. Um adendo preserva o original. Use os [filtros do histórico](#pesquisa-no-prontuário) para localizar evoluções e adendos. Ao trocar de modelo, o formulário guarda os campos em memória só enquanto estiver aberto.
5. Use o plano compartilhado para registrar metas, responsáveis e revisão. Documente encaminhamento, devolutiva, entrega, alta ou transferência. O registro de uma pendência não envia avisos. Ao desligar um usuário, desative o acesso e revise vínculos, cópias e dispositivos já sincronizados. Uma revogação no servidor não recolhe dados offline.

## Pesquisa no prontuário

1. Escolha a pessoa e abra o prontuário compartilhado ou **Minhas anotações restritas**. A pesquisa fica limitada ao histórico aberto. Trocar de pessoa ou de histórico limpa os filtros.
2. Combine texto, período e **Tipo de lançamento**. Escolha **Adendos** para localizar complementos ou **Registros originais** para ver apenas os lançamentos iniciais. No prontuário compartilhado, **Profissional responsável** procura no nome do autor. Uma menção no corpo da evolução não conta como autoria. A pesquisa ignora diferenças de maiúsculas e acentos.
3. **Registrado a partir de** e **Registrado até** incluem os dois dias, pelo horário local do dispositivo. Uma consulta de segunda registrada na terça aparece no filtro de terça. Deixe uma das datas vazia para consultar um período aberto.
4. Confira a abrangência na contagem de resultados. O desktop usa os registros carregados da base local. No portal, a primeira busca considera apenas as páginas carregadas. Com um paciente selecionado, escolha **Pesquisar em todo o histórico** para carregar as demais páginas autorizadas. É possível interromper e retomar a consulta. Os termos e filtros permanecem na interface e não entram nas URLs da API.
5. Em um adendo, use **Ver registro anterior** para consultar a autoria, o horário e o texto que ele complementa. O registro anterior pode estar fora dos filtros escolhidos. No portal, repita a ação se o anterior também for um adendo. Cada consulta verifica o vínculo e fica registrada na auditoria. No desktop, a sequência usa o histórico já carregado da pessoa. **Fechar contexto** recolhe a sequência sem alterar os filtros nem a contagem.
6. Use **Limpar filtros** para rever os registros originais junto com os adendos. A pesquisa se aplica à lista de evoluções e anotações. O resumo clínico, o odontograma e os relatórios têm consultas próprias.

## Cargos no desktop offline

Em **Configurações → Cargos locais → Gerenciar cargos**, entre como proprietário, escolha **Criar cargo**, dê um nome e selecione o perfil de origem. Comece com os módulos bloqueados, libere ao menos um e marque as contas que vão compartilhar o acesso. O mesmo cargo vale para todos os integrantes. A base local tem sua própria lista de cargos, independente do portal e de outras instalações.

| Perfil de origem | Módulos configuráveis |
| --- | --- |
| Recepção | Pacientes, agenda e documentos |
| Profissional clínico | Pacientes, agenda, documentos e prontuário, respeitando os vínculos existentes |
| Financeiro | Financeiro |

Por exemplo, crie **Consulta da agenda** para recepção, com **Só leitura** em Agenda e **Sem acesso** nos demais módulos. A pessoa pode consultar os horários e nomes dos agendamentos, sem abrir a lista de pacientes nem remarcar. A escrita na agenda ou no financeiro e a consulta de documentos ou prontuários permitem escolher pacientes por nome dentro do escopo do perfil. A leitura de documentos permite consultar o catálogo. A exportação e a impressão de relatórios clínicos exigem escrita nos respectivos módulos.

- No cadastro pelo proprietário, escolha o cargo conforme o perfil. Se houver cargos compatíveis, confirme explicitamente o cargo ou o acesso integral do perfil. Administradores continuam podendo criar contas com o perfil padrão. Só o proprietário gerencia cargos.
- Cada conta pode integrar um cargo. Ao alterá-lo, as sessões dos integrantes afetados são revogadas. Em caso de conflito, recarregue e revise os membros. O registro de auditoria inclui mudanças de permissões e identificadores das contas.
- Para transferir pessoas, abra o cargo de origem e desmarque as contas. Em **Destino das contas**, escolha outro cargo já salvo do mesmo perfil. Revise a lista e as permissões atuais e futuras, confirme e salve. Todas as contas desmarcadas vão para o mesmo destino, sem passar pelo perfil integral. Para destinos diferentes, salve uma transferência por vez.
- Se algum dos cargos mudou depois da consulta, use **Recarregar cargos** e refaça a seleção. A transferência e os registros de auditoria são gravados juntos. As contas transferidas continuam sem sincronização móvel. Contas inativas permanecem inativas.
- **Restaurar perfil integral** remove as restrições personalizadas das contas desmarcadas. Essa opção exige confirmação e pode ampliar o acesso. Para desligamento, desative a conta em **Usuários e perfis**.
- A atribuição encerra o pareamento móvel. Os dados que já chegaram ao celular permanecem nele. Não é possível parear a conta de novo enquanto ela tiver um cargo personalizado. Ao migrar para o portal, configure e confira os cargos da clínica antes de convidar os usuários.

## Protocolos de pesquisa no portal

O registro acompanha a documentação institucional do projeto. Consulte a [Lei 14.874/2024](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2024/lei/l14874.htm) e as [orientações do Ministério da Saúde sobre o sistema de ética em pesquisa](https://www.gov.br/saude/pt-br/composicao/orgaos-colegiados/inaep/faq/faq/). Confirme o trâmite aplicável com a instituição responsável.

1. Em **Equipe e cargos**, o titular configura **Pesquisa**. O acesso abrange os protocolos da clínica inteira. Para manter a segregação, use um cargo sem acesso a pacientes e prontuários. Só o titular tem acesso por padrão.
2. Abra **Pesquisa → Cadastrar protocolo**. Registre título, versão, responsável, instituição, objetivo, plano de dados e tratamento do consentimento. Não inclua dados de participantes nos textos livres. Guarde os documentos originais no repositório institucional.
3. Registre o comitê, a referência e a data do parecer externo. Para parecer favorável, defina a próxima conferência interna. A data serve para acompanhamento da equipe. Ela não estabelece a validade do parecer. Use **Registrar conferência** para registrar a verificação e a próxima data.
4. Use **Registrar emenda** para cadastrar a versão seguinte. O painel mostra a nova versão aguardando parecer. A anterior permanece em **Histórico**. Registre suspensões efetivas separadamente. Para encerrar, informe a justificativa e a referência de arquivamento ou do relatório final. O encerramento é definitivo no painel.
5. Use os filtros nas páginas carregadas. Clique em **Carregar mais** para incluir outros protocolos. A busca fica no navegador. O titular pode consultar a trilha pelo UUID em **Detalhes e referência de auditoria**.

### Agenda de conferências internas

Abra **Pesquisa → Agenda de conferências**. Selecione **Até hoje** ou os próximos 7, 30 ou 90 dias. A data de referência vem do dispositivo. Os cartões contam atrasos, prazos de hoje e próximos prazos em toda a clínica, mesmo quando a lista de protocolos foi aberta apenas na primeira página. A agenda inclui apenas versões vigentes com aprovação registrada. Após suspensão, emenda ou encerramento, o prazo anterior sai da agenda.

Use **Carregar mais conferências** para consultar as páginas seguintes. Com acesso de leitura, abra **Histórico** para conferir o parecer. Com escrita, **Registrar conferência** confirma a versão atual antes de abrir o formulário. Informe as providências e uma próxima data posterior ao evento. Se outra pessoa mudou a versão, revise a agenda antes de continuar. A agenda serve ao controle interno e não envia lembretes externos.

O módulo não envia projetos ao CEP, verifica a autenticidade do parecer ou inclui participantes. Os registros assistenciais de consentimento são independentes. Não há abertura automática de acesso, geração de coortes ou exportação de prontuários. Este painel usa a base da clínica compartilhada e não integra o desktop offline.

## Investigar acessos a um paciente

1. Copie o identificador completo no cadastro em **Pacientes**. Confira a pessoa por mais de um dado. Use o UUID na busca, sem digitar nomes, documentos pessoais ou informações clínicas.
2. No portal, entre como titular e abra **Auditoria**. Informe o identificador do paciente e, se necessário, o identificador do usuário ou do recurso. Use **Buscar referência**. O filtro de resultado separa sucessos, negativas e falhas. **Carregar mais** conserva os filtros. Confira o identificador da conta mesmo quando o nome atual estiver disponível.
3. No computador local, o titular ou administrador abre **Configurações → Auditoria deste computador → Ver auditoria**. Cole o identificador, selecione **Filtrar por paciente** e confira o resultado desejado. A pesquisa usa os vínculos disponíveis entre os eventos e os registros locais, incluindo relatórios, anotações restritas, medidas, consentimentos e pendências. A tela não exibe o conteúdo desses registros.
4. Diferencie tentativa, retorno de dados, solicitação de impressão e entrega. O portal pode carregar uma página de registros para uma pesquisa ou um seletor. Isso não comprova que o usuário leu cada item. A própria consulta da auditoria é registrada.

A pesquisa tem limites. Eventos antigos sem associação, relatórios agregados, composição de grupos e arquivos já retirados do banco podem ficar fora da busca. Consulte também a trilha geral e os arquivos preservados. Os históricos do portal e de cada computador são independentes.

## Anotações restritas e continuidade do cuidado

No prontuário, selecione a pessoa e abra **Minhas anotações restritas**. O portal precisa de leitura de pacientes para exibir o seletor. A escrita exige permissão de escrita em prontuários. A busca e os adendos ficam no histórico escolhido. Use **Voltar ao prontuário** para criar separadamente a síntese de que a equipe precisa. A troca de área ou paciente descarta campos ainda não salvos.

Esta área aplica uma restrição por autor dentro do sistema. Ela não transfere registros anteriores nem substitui o prontuário compartilhado. A revogação do vínculo interrompe novas consultas do autor. Planeje previamente o tratamento de pedidos de acesso, supervisão, desligamento, sucessão de custódia e divulgação legalmente exigida com o responsável técnico. O sistema não inclui uma via de acesso excepcional. Mantenha protocolos de testes e outros materiais que exigem guarda especial em ambiente próprio. Consulte o [manual do CFP sobre registros e documentos](https://site.cfp.org.br/wp-content/uploads/2025/11/Manual_Orientativo.pdf).

Backups completos incluem as anotações. A proteção depende também da guarda das chaves e do controle de administradores e redefinições de senha. Não existe chave privada individual para esse módulo. O desktop não exporta essas anotações para o portal nem para dispositivos móveis. Mantenha o ambiente de origem e as cópias protegidas quando migrar.

## Conferir permissões por cargo no portal

Como titular, abra **Equipe e cargos → Editar cargo**. Confira as quantidades de contas ativas, aguardando ativação e inativas. Expanda **Ver contas deste cargo** para identificar as pessoas. Uma alteração do cargo vale para todas essas contas quando estiverem ativas.

- A prévia mostra os níveis que vão mudar. Em **Relatórios clínicos**, verifique também Pacientes e Prontuários. O escopo geral não dispensa o vínculo exigido no prontuário. Pesquisa abrange os projetos da clínica inteira.
- Se alguém alterar o cargo ou a composição da equipe durante a edição, o portal mantém o formulário para consulta. **Atualizar equipe** descarta as alterações locais e permite conferir a nova situação antes de repetir a edição.
- Abra **Histórico de permissões** para revisar autor, data, escopo, níveis e contagens por versão. O histórico cobre apenas os eventos disponíveis na auditoria online. Para uma mudança individual de cargo, consulte a auditoria da conta.

## Remover um profissional da equipe

1. Confira consultas futuras, pendências abertas e necessidade de continuidade do cuidado. Retirar o vínculo não transfere agendamentos nem altera a autoria dos registros.
2. No desktop, o profissional clínico precisa estar vinculado e ser o responsável pelo agendamento para consultá-lo ou alterá-lo. Sem vínculo, também perde acesso à geração e à exportação de documentos daquele paciente. Titular, administração e recepção mantêm os acessos administrativos previstos em seus papéis. A trilha registra listagens, alterações e recusas de acesso sem copiar o título do documento para os novos eventos de exportação.
3. No portal, o prontuário exige vínculo. Para restringir agenda, documentos e financeiro aos pacientes vinculados, confira também o escopo do cargo. O desligamento de um funcionário exige desativar sua conta em cada base em que tiver acesso.
4. Confira os dispositivos. O desktop desativa o pareamento local afetado pela remoção. Revogue também o dispositivo na API e providencie a limpeza de cópias já enviadas. Dados em trânsito, telas já abertas, exportações e backups não são apagados pela retirada do vínculo. Consulte [verificação de pareamento](verification-handoff.md).

## Acompanhar a agenda

Em **Relatórios → Comparecimento e faltas**, selecione o período, incluindo o dia final, pelo fuso do dispositivo. Filtre por profissional e tipo de atendimento. Cada agendamento conta uma vez, mesmo no atendimento em grupo. O painel usa a situação atual dos registros, que pode mudar com correções posteriores.

- A taxa de faltas divide faltas pela soma de realizados e faltas. Agendamentos em aberto e cancelados ficam fora dessa base. O cálculo adapta ao Healthly a distinção entre faltas, comparecimentos e cancelamentos descrita pelo [NHS England](https://www.england.nhs.uk/long-read/reducing-did-not-attends-dnas-in-outpatient-services/).
- A taxa de cancelamento divide cancelamentos pelo total de agendamentos do período. O traço indica ausência de denominador. Em dez agendamentos com três realizados, uma falta, dois cancelamentos e quatro em aberto, o painel mostra 25% de faltas e 20% de cancelamentos.
- No desktop, titular e administrador veem o conjunto da clínica. Profissionais clínicos veem seus atendimentos com vínculo ativo. O financeiro não recebe a agenda no painel. No portal, configure leitura de Agenda e Relatórios e confira o escopo de vínculos do cargo.

## Revisar alergias e medicamentos

Ao selecionar um paciente no prontuário compartilhado, confira o nome e o **Resumo clínico**. Cada lista tem sua própria fonte, data de registro, autoria e revisão. Use **Atualizar** para buscar alterações de outros computadores. Confira também as evoluções antigas, que permanecem em texto livre.

- **Ainda não revisado nesta base** indica falta de registro estruturado. **Informação desconhecida** indica que houve uma revisão sem informação suficiente. Só registre ausência conhecida quando a fonte permitir essa afirmação. Essa distinção segue a referência [HL7 FHIR sobre alergias e intolerâncias](https://hl7.org/fhir/R4/allergyintolerance.html).
- Em **Alergias e intolerâncias**, informe substância, reação, quando ocorreu, gravidade relatada e se é suspeita ou confirmada. Quando não souber a data, registre essa incerteza.
- Em **Medicamentos em uso**, informe produto, regime relatado e se o uso ainda precisa de confirmação. Registre a fonte, por exemplo o paciente, um familiar ou outro profissional, conforme a distinção de [MedicationStatement do HL7 FHIR](https://hl7.org/fhir/R4/medicationstatement.html). A lista não emite receita, verifica interações ou recomenda condutas.
- Para corrigir ou retirar itens, use **Revisar** na lista correspondente. Confira a lista inteira, registre a fonte atual e explique as mudanças. **Histórico** abre uma revisão anterior por vez. Em conflito, confira a versão mais recente antes de reaplicar mudanças.
- As listas são visíveis à equipe vinculada com acesso ao prontuário. A migração inicial v3 leva as revisões do resumo para o portal. Os backups locais incluem essas listas. A sincronização móvel não as inclui. Na mudança de base, confira os registros de origem e revise as listas na nova base.

## Consentimentos por finalidade

Em **Prontuário → Consentimentos**, confira a decisão do paciente ou de quem o representa. Registre uma finalidade de cada vez, o procedimento ou conjunto de informações abrangido, o destinatário quando houver, a data e uma referência que permita localizar a evidência. Para um representante legal, identifique a pessoa e registre o fundamento da representação após conferência. Guarde o comprovante original com acesso controlado.

Use **Registrar revogação** na concessão correspondente. A equipe verá o registro original e a revogação com seus respectivos autores. Uma recusa avulsa não revoga concessões anteriores. Atualize a tela e confira todas as decisões que abrangem o mesmo escopo antes de agir. Em caso de divergência, esclareça a decisão com o paciente. A validade é inclusiva até a data indicada, conforme o calendário do dispositivo.

A [LGPD, arts. 8º, 11 e 14](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) orienta a distinção entre finalidades, a revogação facilitada e gratuita e o cuidado com dados de crianças e adolescentes. Defina com a clínica o canal de revogação e avalie a hipótese legal aplicável a cada tratamento de dados sensíveis. Para telessaúde, confira o consentimento informado do paciente ou representante legal conforme a [Lei 14.510/2022](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2022/lei/l14510.htm).

A transferência inicial v3 leva o histórico de decisões para o portal. Confira os totais de concessões, recusas e revogações no comprovante. A sincronização móvel não inclui essas decisões.

O registro é declaratório. A clínica continua responsável por validar a representação, colher o consentimento quando necessário, atender pedidos e comunicar a revogação aos envolvidos. O sistema não assina o termo. Há uma verificação específica no campo de diagnóstico do relatório médico circunstanciado, descrita abaixo. As demais decisões não bloqueiam automaticamente atendimentos ou compartilhamentos.

## Comparar medidas ao longo do tempo

Em **Prontuário**, escolha o paciente e abra **Medidas de acompanhamento**. Use **Nova medida** para registrar o indicador ou domínio, o método ou instrumento com versão, a unidade, o valor e a data em que a medida foi obtida. A data de registro e o autor ficam separados. Essa distinção segue a modelagem de [Observation do HL7 FHIR R4](https://hl7.org/fhir/R4/observation-definitions.html). O formato da API é próprio do Healthly.

- Use **Repetir medida** para reaproveitar indicador, método e unidade. Confira se as condições são comparáveis antes de registrar o valor. Especifique a fonte ou o respondente no método quando afetar a comparação.
- O painel agrupa por igualdade exata desses três campos. A variação é o último valor válido menos o primeiro, sem converter unidades. Se houver mais de um valor válido no dia inicial ou final, o painel não presume a ordem das medições. Ele não atribui diagnóstico, faixa de normalidade ou significado à mudança.
- Quando há medidas válidas em pelo menos duas datas, o gráfico mostra os valores no tempo. O eixo vertical acompanha o intervalo observado. Consulte a mínima e a máxima na legenda. Datas repetidas aparecem sem linha de conexão. Pontos sobrepostos continuam disponíveis no histórico textual.
- Para comparar um período específico, selecione **Medida inicial** e **Medida final** e clique em **Comparar medidas**. Quando o primeiro ou o último dia tem mais de uma medida, escolha o registro pelo valor, autor e horário de lançamento. Os pontos selecionados ganham contornos escuros e o resultado repete as duas datas e valores. A comparação exige datas diferentes em ordem crescente. No portal, o servidor confere o par e o vínculo atual. No desktop, a aplicação relê o histórico local antes de exibir a diferença.
- O autor pode invalidar um lançamento com justificativa e registrar o valor corrigido separadamente. A equipe vê o original riscado. Atualize a tela para conferir mudanças de outros computadores.
- O conteúdo é compartilhado com a equipe vinculada com acesso ao prontuário. Não inclua itens de testes, protocolos restritos ou informações privativas. As evoluções antigas em texto livre não entram no cálculo. Documente a avaliação profissional no prontuário.
- As medidas do desktop ficam no backup completo local. A transferência inicial v3 inclui as medidas e suas invalidações. A sincronização móvel não inclui essa série.

## Consulta e retorno em Medicina e Psiquiatria

Os modelos tomam como referência a [Resolução CFM 2.057/2013, páginas 27 e 28](https://sistemas.cfm.org.br/normas/arquivos/resolucoes/BR/2013/2057_2013.pdf#page=27) e os arts. 2º a 4º da [Resolução CFM 2.381/2024](https://sistemas.cfm.org.br/normas/arquivos/resolucoes/BR/2024/2381_2024.pdf#page=2).

- Em **Consulta médica**, registre a história, os antecedentes, os medicamentos e as reações. Indique se o exame foi realizado, limitado ou não realizado. Se houver limitação, registre as circunstâncias e providências. Complete avaliação, conduta, orientações e seguimento.
- Em **Retorno médico**, documente evolução, resposta ao tratamento, eventos adversos, reavaliação e próximos passos. Confira também as listas de alergias e medicamentos. Elas não mudam com o preenchimento destes formulários.
- O perfil **Psiquiatria** também tem **Avaliação psiquiátrica** e **Retorno psiquiátrico**. Registre o estado mental, os riscos e fatores de proteção avaliados, as medidas adotadas e a continuidade. O sistema não calcula risco nem recomenda tratamento. O conteúdo do prontuário é compartilhado com vinculados autorizados.

### Relatório médico circunstanciado

1. Confira o perfil profissional. Use o formato `CRM-SP 00000` como exemplo de conselho, UF e número. O sistema confere a estrutura básica. A clínica verifica a inscrição, a especialidade e o RQE.
2. Para incluir diagnóstico ou CID, registre antes a decisão em **Consentimentos → Diagnóstico e CID em relatório médico**. Use o destinatário e a finalidade exatos do documento. O histórico de consentimentos é compartilhado com a equipe vinculada. Mantenha o diagnóstico fora do escopo e da referência ao comprovante.
3. Abra **Meus relatórios clínicos → Preparar relatório → Relatório médico circunstanciado**. Confira identificação, CPF quando houver, representação, RQE quando houver, contato e endereço profissional. Preencha o início do acompanhamento, a evolução, a terapêutica e o prognóstico. Use **Incluir diagnóstico ou CID** somente com autorização expressa. Selecione **Consultar autorização** e confira o termo original.
4. A aplicação verifica o campo de diagnóstico ao gravar, revisar e solicitar a impressão. Para o mesmo paciente, destinatário e finalidade, considera a decisão específica mais recente pela data da decisão e depois pela ordem de registro. Recusa posterior, revogação da concessão selecionada ou expiração impedem seu uso. A validade desse controle inclui o último dia no fuso UTC−03. A lista geral de consentimentos usa o dia local do dispositivo. Se a autorização mudou, confira o histórico e crie uma nova versão. O diagnóstico não é preenchido automaticamente.
5. Revise todos os textos. O sistema não detecta diagnóstico inserido manualmente na narrativa nem impede cópias externas. Confira novamente a autorização antes da entrega. A assinatura é externa. O registro de uma entrega já realizada preserva a versão correspondente e não concede nova autorização de impressão.

## Da entrevista ao encerramento em psicoterapia

Na área de Psicoterapia, Psicologia, Medicina ou Psiquiatria, abra o prontuário do paciente e escolha o modelo adequado. A oferta do modelo não atesta qualificação nem libera documentos de outra profissão. As referências do [CFP sobre a prática da psicoterapia](https://site.cfp.org.br/wp-content/uploads/2025/08/Psicoterapia_WEB.pdf) e sobre [registro documental](https://satepsi.cfp.org.br/docs/ResolucaoCFP0012009.pdf) orientam a aplicação em Psicologia. As outras profissões devem conferir suas próprias normas.

1. Em **Entrevista inicial de psicoterapia**, resuma a demanda, os objetivos, os recursos de apoio e os limites de sigilo discutidos. Registre a participação de responsável quando aplicável. Uma referência à autorização ou o planejamento do atendimento não concedem autorização. Confira a documentação e use **Consentimentos** para decisões que a aplicação contempla.
2. Em **Evolução em psicoterapia**, descreva somente a síntese pertinente à continuidade do cuidado. Uma sessão interrompida pede o registro das circunstâncias e providências. Se houver comunicação com a rede, diferencie o que foi feito do que ficou combinado. Cadastre as pendências separadamente em Acompanhamento. O modelo livre **Sessão de psicoterapia** continua disponível.
3. Em **Revisão do plano de psicoterapia**, confronte os objetivos com a evolução observada e a percepção da pessoa. Registre os ajustes ou a preparação para o encerramento. Esses três modelos, quando remotos, pedem plataforma, privacidade e alternativa em caso de interrupção. Não registre credenciais, links ou transcrições.
4. Em **Encerramento de psicoterapia**, diferencie conclusão acordada, interrupção, perda de contato e transferência. Documente as providências pertinentes. O registro não encerra automaticamente o cadastro, as metas nem os horários da agenda.

### Prévia da evolução compartilhada

Antes de salvar uma nova evolução de qualquer área, abra **Conferir texto compartilhado**. O texto é composto no dispositivo e inclui o complemento livre, inclusive após mudar o modelo. Confira esse complemento e os dados de terceiros. A edição fecha a prévia e apaga o texto exibido. Reabra para conferir a versão atual. O horário do portal aparece em UTC com sufixo `Z`, enquanto o desktop exibe o fuso local.

O botão de salvar continua separado. A prévia não inclui anotações restritas, não grava rascunhos e não faz triagem automática de conteúdo sensível. Se precisar registrar informação exclusiva do autor, use **Minhas anotações restritas** e confira a política da clínica. As correções posteriores são feitas por adendo.

## Avaliação psicológica e devolutiva

Selecione o perfil **Psicologia**. Os três modelos abaixo ficam no prontuário compartilhado. Registre apenas o que a equipe vinculada precisa saber. Evite itens de testes, respostas, protocolos e conteúdo privativo. O Healthly não avalia a adequação dos instrumentos e não consulta o SATEPSI automaticamente.

1. Em **Planejamento da avaliação psicológica**, registre finalidade, questões a esclarecer, limites, fontes fundamentais, eventuais fontes complementares, adaptações e acordos. Confira a [orientação do SATEPSI sobre fontes de informação](https://satepsi.cfp.org.br/faq.cfm) e, quando usar testes, a situação e as condições de uso do instrumento.
2. Em **Avaliação psicológica**, crie uma entrada por etapa. Na coleta, registre as pendências. Na integração, inclua também uma síntese pertinente à equipe. Na conclusão, registre síntese, devolutiva e limites. Em caso de interrupção, descreva o motivo e as providências. Mudar de etapa no formulário oculta os campos incompatíveis e exclui esses valores do envio. Depois de salvar, faça correções por adendo.
3. Em **Devolutiva psicológica**, informe a finalidade e o vínculo do destinatário. Quando realizada, resuma o que foi comunicado. Se houver impedimento ou reagendamento, descreva as providências. Indique os acordos para continuidade. Essa entrada não registra a entrega de um documento.

Para preparar **Relatório psicológico** ou **Laudo psicológico**, use **Meus relatórios clínicos**. O autor define a validade do conteúdo conforme a finalidade. O sistema a insere ao final do texto da minuta. Confira a via antes da assinatura externa. Se uma versão antiga não tiver o campo de validade, use **Criar nova versão** para revisar e imprimir.

Ao registrar a entrega, indique a entrevista realizada, sua data e os participantes, ou documente a impossibilidade com justificativa. Esses dados ficam no histórico privado do autor e nos backups. Não entram na via impressa nem são copiados para o prontuário compartilhado. Para uma revisão antiga já entregue externamente, registre a entrega na própria versão. Guarde o comprovante fora do sistema. Veja as seções 4.4 e 4.5 do [Manual Orientativo do CFP](https://site.cfp.org.br/wp-content/uploads/2025/11/Manual_Orientativo.pdf#page=35).

## Do primeiro registro ao encerramento em Fonoaudiologia

Os modelos usam como referências os arts. 13 e 14 da [Resolução CFFa 777/2025](https://fonoaudiologia.org.br/resolucoes/resolucoes_html/CFFa_N_777_25.htm) e os arts. 7º e 8º da [Resolução CFFa 645/2021](https://www.fonoaudiologia.org.br/resolucoes/resolucoes_html/CFFa_N_645_21.htm). O profissional precisa conferir o que se aplica ao caso, inclusive nos campos sem asterisco. As validações do aplicativo não avaliam o conteúdo clínico.

Em **Prontuários**, confirme a pessoa atendida e a identificação do profissional de Fonoaudiologia. Abra um novo registro, selecione o modelo e confira data, hora e modalidade. Para triagem, avaliação, exame e terapia remotos, informe a plataforma sem incluir senhas ou links de acesso. No atendimento domiciliar, descreva a referência de cuidado, os contatos pertinentes e as orientações para intercorrências.

| Momento | Como registrar |
| --- | --- |
| Triagem | Informe demanda, área, procedimento, achados, limitações, encaminhamentos e orientações. |
| Avaliação | Registre anamnese, informante, comunicação funcional, testes e resultados pertinentes, encaminhamentos, retornos, conduta, recomendações e orientações. |
| Exame | Escolha a área e descreva exame, instrumentos, limitações e interpretação. Em avaliação ou exame em andamento ou inconclusivo, registre as pendências. Ao concluir, indique a conclusão e a referência do laudo. |
| Terapia | Registre condições atuais e execução integral, parcial ou impedida. Na execução parcial, informe o realizado e os impedimentos. Na impedida, o formulário dispensa descrição de procedimentos e evolução. Registre a continuidade. |
| Ausência ou atraso | Selecione a ocorrência. Para atrasos, informe duração e impacto. Registre contato e providências. Atualize a situação na agenda separadamente. |
| Encerramento | Escolha alta, suspensão, interrupção justificada, abandono ou óbito. Registre o fundamento e a síntese da evolução. Exceto em óbito, descreva a orientação para continuidade. O registro não altera vínculos, agenda nem outras linhas de cuidado. |

O formulário mantém os valores ocultos apenas durante a edição. Confira os campos visíveis antes de salvar. Ao retomar uma avaliação inconclusiva, crie um novo registro e referencie o exame anterior. O sistema não abre uma pendência automaticamente. Para acompanhar o retorno, use **Pendências da equipe**. Para localizar um evento, pesquise o nome do modelo ou o motivo, como `suspensão`, no histórico do paciente.

Em **Meus relatórios clínicos**, prepare a minuta de laudo, parecer ou relatório para o destinatário. Confira datas dos procedimentos e da emissão, identificação profissional, métodos, limites, conclusão quando aplicável e encaminhamentos. A assinatura ocorre externamente. O campo de referência do laudo no prontuário não anexa o documento.

## Consulta e acompanhamento em Nutrição

Os modelos guiados complementam **Avaliação nutricional** e **Retorno nutricional**, que continuam disponíveis. A referência para os campos de avaliação, evolução e alta foi a [Resolução CFN 594/2017, artigos 4º a 7º](https://cfn.org.br/wp-content/uploads/resolucoes/DOU_593.pdf#page=2). A equipe deve verificar a identificação da pessoa, as normas aplicáveis e os protocolos do serviço antes da adoção.

1. Em **Primeira consulta de Nutrição**, registre a triagem, o histórico e a avaliação do consumo e do acesso aos alimentos. Indique o método, a data e as unidades das medidas. Se a antropometria estiver parcial ou indisponível, registre as limitações e providências. A aplicação não calcula IMC nem atribui diagnóstico.
2. Para acompanhar uma série, lance cada valor em **Medidas de acompanhamento** com o mesmo método e unidade quando apropriado. O texto da evolução não alimenta o gráfico automaticamente.
3. Em **Reavaliação nutricional**, informe o período, o plano anterior, a resposta e a avaliação atual. Ao manter o plano, identifique a versão e justifique a decisão. Ao ajustar, registre a conduta e a referência da nova versão. A referência é textual. Não existe vínculo automático com a via privada nem alteração do documento ao salvar a evolução.
4. Em **Educação alimentar e nutricional**, registre os objetivos pactuados, a atividade, as barreiras e os próximos passos. Evite identificar terceiros no prontuário individual.
5. Em **Encerramento do acompanhamento nutricional**, registre o desfecho. Na alta, inclua a orientação final ou a justificativa de dispensa. Na transferência, registre o destino e as informações pertinentes à continuidade. O cadastro e os compromissos da agenda permanecem independentes.

## Plano alimentar e relatório nutricional

Use o perfil **Nutrição**. Cadastre o conselho com região e número, por exemplo `CRN-3 00000` (formato ilustrativo). O sistema verifica o formato básico no plano alimentar. A clínica precisa conferir a habilitação do profissional. Os campos foram orientados pela [Resolução CFN 594/2017](https://cfn.org.br/wp-content/uploads/resolucoes/DOU_593.pdf#page=2) e pelas [orientações do CRN-3 sobre prescrição dietética](https://crn3.org.br/duvidas/atuacao-profissional).

1. Registre a avaliação e a conduta no prontuário. Confira alergias, intolerâncias, restrições e os dados de identificação. O modelo **Plano alimentar** do prontuário compartilha o registro com a equipe vinculada e autorizada.
2. Em **Meus relatórios clínicos → Preparar plano alimentar**, elabore a via para o destinatário. Preencha a data e a hora local do plano, o valor energético com unidade, a via, a consistência, os nutrientes relevantes e o fracionamento. Use **Adicionar refeição** para incluir horários, alimentos, medidas, volumes e alternativas. O limite de 16 refeições é do sistema.
3. Complete as orientações e o acompanhamento. Confira os valores e as unidades. O Healthly não calcula dietas, compara restrições automaticamente ou gera recomendações alimentares.
4. Salve a minuta privada. Para corrigir, use **Criar nova versão** antes da entrega. Revise, imprima a minuta e providencie a assinatura externa. Registre a entrega e a referência da via assinada. A via privada não gera entrada automática no prontuário.
5. Na consulta seguinte, use **Retorno nutricional** no prontuário. Em **Preparar relatório → Relatório nutricional**, descreva o período, os indicadores, a intervenção, a resposta e os próximos passos conforme a finalidade e o destinatário.

## Cuidado farmacêutico e conciliação

No perfil **Farmácia**, use **Consulta farmacêutica** para registrar objetivos, fontes, uso relatado, possíveis barreiras e plano. Na transição entre serviços, abra **Conciliação farmacêutica**. Compare os relatos do paciente ou cuidador com a documentação disponível e registre lacunas, inclusive quando faltar a prescrição de referência. O fluxo segue o conceito de [conciliação do Ministério da Saúde](https://www.gov.br/saude/pt-br/composicao/sectics/daf/cuidado-farmaceutico-no-sus/glossario/c).

- Com divergências esclarecidas, documente a comunicação e a decisão. Com pendências, indique também a próxima ação, o responsável e o prazo. Cadastre o retorno separadamente em Acompanhamento.
- Em **Seguimento farmacoterapêutico**, registre a evolução e, quando houver suspeita de evento adverso, as providências. A aplicação não envia notificações externas.
- Para uma via restrita ao autor, abra **Meus relatórios clínicos** e escolha **Relatório farmacêutico**. O modelo de mesmo nome dentro da evolução fica no prontuário compartilhado.
- O modelo anterior **Conciliação de medicamentos** continua disponível para Farmácia, Medicina, Psiquiatria e enfermeiros.

### Conferir o resumo clínico

A evolução não substitui os itens do resumo. Em **Revisar**, preencha a lista inteira, a fonte e a justificativa. Use **Conferir alterações** antes de salvar ou consulte **Histórico** para comparar revisões consecutivas. Uma revisão pode mudar apenas a fonte ou a justificativa. Leia os textos de cada versão para avaliar essas mudanças.

A comparação preserva repetições e ignora a ordem das linhas e espaços nas extremidades. Mudar uma dose, a certeza de uma alergia ou a grafia gera uma saída e uma entrada. A retirada de uma linha não confirma suspensão de uso. A equipe continua responsável pela conferência, sem prescrição automática ou alertas de interação.

## Enfermagem por categoria profissional

Os arts. 6º a 8º da [Resolução Cofen 736/2024](https://www.cofen.gov.br/resolucao-cofen-no-736-de-17-de-janeiro-de-2024/) reservam ao enfermeiro o diagnóstico e a prescrição de enfermagem e descrevem a participação supervisionada de técnicos e auxiliares. O Healthly diferencia os modelos pela categoria cadastrada. A instituição precisa conferir a habilitação, o registro no Coren, o escopo de cada integrante e a supervisão efetiva.

### Configuração

- No portal, o titular abre **Equipe e cargos → Identificação profissional**. Escolha a área com a categoria entre parênteses. Confira também as permissões do cargo e o vínculo com o paciente. Uma alteração do perfil vale para as próximas requisições. Reabra a tela de registro para carregar o novo catálogo.
- No desktop, o titular ou administrador escolhe a categoria em **Configurações → Usuários e perfis**. Para um cadastro anterior de Enfermagem, escolha **Definir categoria de enfermagem**. A operação preserva a identificação já cadastrada, registra a alteração na auditoria e encerra as sessões locais do profissional. Solicite que ele salve seu trabalho antes da mudança. A troca de categoria não atualiza o número de inscrição. Se a inscrição também mudou, confira a identificação antes de emitir qualquer documento.
- A área antiga **Enfermagem** mantém a anotação básica e os modelos comuns. Não há promoção automática a enfermeiro. As anotações anteriores permanecem no histórico. Cargos administrativos não recebem acesso ao prontuário ao configurar o cadastro.

### Registro do atendimento

1. **Consulta de enfermagem** reúne relato, avaliação, diagnósticos, prioridades, resultados esperados e prescrição registrados pelo enfermeiro. Informe se a implementação foi realizada, parcial ou programada. Quando parcial, documente tanto os cuidados prestados quanto as pendências. Finalize com evolução e orientações.
2. Em **Evolução de enfermagem**, o enfermeiro registra a avaliação atual e a comparação com as metas. A opção de alterar o plano solicita os diagnósticos revistos, resultados e nova prescrição. A opção de encerrar solicita o motivo e a continuidade. O modelo anterior **Processo de enfermagem** continua disponível para enfermeiros.
3. Técnicos e auxiliares usam **Anotação de enfermagem sob supervisão** ou **Checagem de cuidados sob supervisão**. Identifique o enfermeiro supervisor e a orientação recebida. Para o enfermeiro existe **Checagem de cuidados pelo enfermeiro**.
4. Na checagem, indique a referência da prescrição, o cuidado previsto e o que ocorreu. Quando não realizado ou recusado, registre o motivo, a comunicação e as providências. Se houve intercorrência, registre a descrição, horário e conduta. Confira os dados antes de gravar. Para corrigir, crie um adendo.

O texto de supervisão é uma referência informada pelo autor. A checagem não produz assinatura do supervisor, não altera uma ordem eletrônica e não fecha pendências de outros módulos. Os controles limitam modelos guiados. A equipe continua responsável pelo conteúdo dos campos livres e pelas atribuições profissionais. O sistema não propõe diagnósticos ou prescrições.

## Odontologia e odontograma por atendimento

No prontuário de um paciente vinculado, escolha **Novo registro** com o perfil Odontologia. Há quatro modelos guiados. O modelo livre anterior continua disponível.

1. Em **Exame odontológico**, registre história, precauções, exame e avaliação. Em **Local do registro**, selecione dentes, região bucal ou ambos. O odontograma representa apenas os elementos descritos neste evento. Um botão sem marcação não indica um dente saudável, ausente ou examinado.
2. Selecione o número na arcada. A direita do paciente fica à esquerda da tela. Escolha as faces aplicáveis e preencha a descrição. Sem face, o registro vale para o elemento inteiro. Para descrever achados diferentes em várias faces, identifique cada um no texto. A lista abaixo do mapa resume a seleção. **Remover do registro** exclui o item do rascunho atual. Confira os dados antes de salvar.
3. Em **Plano de tratamento odontológico**, detalhe as alternativas, os procedimentos propostos e a decisão informada. No aceite parcial, registre tanto a escolha quanto os itens pendentes ou recusados. A referência ao termo não coleta uma assinatura.
4. Em **Evolução odontológica**, descreva o que foi efetivamente realizado e a etapa correspondente. Se houver intercorrência, documente a conduta e a comunicação. Em caso de falta, use **Ausência em Odontologia** e atualize também a agenda. A gravação do texto não muda o agendamento.
5. Abra **Histórico por dente** no prontuário compartilhado e escolha o número do dente. O painel aparece quando há odontogramas reconhecidos e independe da busca por texto. Mostra as descrições da mais recente para a mais antiga pela data de gravação. No portal, a data do evento também aparece quando disponível na estrutura. Confira **Ver registro de origem** e leia os adendos. Uma correção pode tratar de qualquer parte do atendimento, inclusive de outro dente.
6. Quando o portal indicar **Histórico parcial**, carregue as páginas anteriores. Com o perfil Odontologia e a pesquisa em branco, use **Carregar todo o prontuário para consultar dentes**. Essa opção lê todas as páginas disponíveis do prontuário compartilhado do paciente selecionado, inclusive as evoluções de outras áreas. É possível interromper o carregamento entre páginas. Não há consulta de anotações restritas nesse painel.
7. No desktop e em registros importados, o painel procura blocos de texto no formato dos modelos guiados. A indicação **Identificado no texto** pede conferência no original. Textos livres e documentos antigos podem ficar fora da lista. Para complementar a consulta, pesquise por `16 |` ou por outras menções ao dente e confira o contexto.

O sistema preserva cada registro separadamente. Não há consolidação automática do estado atual da boca, periodontograma, interpretação de imagem ou faturamento TISS. Mantenha os exames e documentos assinados sob guarda da clínica. Considere o [manual de prontuário do CFO](https://website.cfo.org.br/wp-content/uploads/2026/03/CFO_Manual_do_Prontuario_Ebook_v2.pdf#page=19), a [ficha de saúde bucal do Ministério da Saúde](https://www.gov.br/saude/pt-br/composicao/saps/brasil-sorridente/sb-brasil/arquivos/2020/ficha_exame_sb.pdf) e a [tabela de faces da ANS](https://fhir-hm.ans.gov.br/CodeSystem-tuss-32.html). Os controles de preenchimento são decisões do aplicativo.

## Reabilitação em Fisioterapia e Terapia Ocupacional

Com o perfil profissional da área, abra o prontuário do paciente vinculado. Os modelos anteriores **Avaliação fisioterapêutica** e **Perfil ocupacional** continuam disponíveis. Para acompanhar um episódio de reabilitação, use os modelos guiados da área.

1. **Avaliação e plano** reúne demanda, antecedentes, exame ou perfil ocupacional, resultados complementares, diagnóstico profissional, prognóstico e objetivos. Descreva métodos, recursos, frequência prevista, estimativa de atendimentos e quando revisar. Em Fisioterapia, detalhe as limitações físico-funcionais. Em Terapia Ocupacional, inclua rotina, participação, qualidade de vida e ambiente.
2. **Sessão** registra o estado inicial e o que foi realizado. Na execução parcial, informe também os impedimentos. Se a sessão foi impedida, os campos de procedimentos e resposta ficam fora do registro. Ao registrar uma intercorrência, descreva conduta e comunicação. Registre faltas também na agenda quando aplicável.
3. **Reavaliação** permite manter o plano, reformulá-lo ou indicar encerramento. Compare com o ponto de partida e registre a decisão. Lance separadamente medidas e metas nos painéis de acompanhamento para vê-las em série. O texto da sessão não gera lançamentos automáticos.
4. **Encerramento** distingue alta, transferência, interrupção e abandono. Em transferência, indique destino e pendências. Em abandono, documente as tentativas de contato. O desfecho documenta o episódio e mantém o cadastro do paciente.
5. Para preparar uma via individual, abra **Meus relatórios clínicos** e escolha o relatório da área. O texto elaborado no prontuário compartilhado permanece acessível à equipe autorizada. A minuta privada segue o fluxo de revisão e entrega do autor.

Confira a identificação do profissional e o CREFITO. Se houver estágio, preencha os dados do estagiário e do supervisor e informe onde estão as assinaturas. O registro dessa referência não assina o documento. A clínica precisa validar a documentação de supervisão. Os campos condicionais são escolhas de implementação apoiadas nas resoluções [COFFITO 414](https://www.coffito.gov.br/nsite/?p=3177) e [COFFITO 415](https://www.crefito13.org.br/public/legislacoesarquivos/resolucao_415_12.pdf).

## Atendimentos em grupo

O [Manual Orientativo do CFP, página 24](https://site.cfp.org.br/wp-content/uploads/2025/11/Manual_Orientativo.pdf#page=24) e a [Resolução CFP 001/2009, art. 5º](https://satepsi.cfp.org.br/docs/ResolucaoCFP0012009.pdf#page=3) orientaram a separação entre registro coletivo e documentação individual nos grupos regulares de Psicologia.

1. Em **Prontuários → Atendimentos em grupo**, abra **Nova sessão**. Escolha uma identificação estável para o grupo, evitando nomes de pacientes. Registre data, duração, objetivo, atividades, evolução coletiva e encaminhamentos. O filtro de identificação atua nas páginas já carregadas.
2. Selecione cada pessoa presente e use **Adicionar participante**. Confira a identidade antes de digitar a evolução. Evite nomes ou fatos que identifiquem terceiros. O sistema separa os campos e não detecta informações indevidas digitadas em texto livre.
3. Confira todas as evoluções e selecione **Salvar sessão e evoluções**. O sistema grava a sessão e uma entrada de prontuário por participante na mesma transação. Cada entrada individual contém data, duração e a evolução correspondente. Um adendo individual segue o fluxo habitual do prontuário.
4. Em outra data, **Nova sessão deste grupo** reaproveita apenas a identificação. Selecione os participantes presentes novamente. A lista coletiva é exclusiva do autor enquanto ele mantém vínculo clínico com todos os presentes. A perda de um vínculo oculta aquela sessão coletiva na próxima consulta, sem apagar registros.
5. Para complementar ou corrigir o registro coletivo, abra **Adendos**. Confira o original e os adendos já registrados, preencha o motivo e o texto e selecione **Salvar adendo**. O número ao lado do botão indica quantos adendos existiam na última consulta. Cada adendo mantém autoria e data. A lista de participantes e os prontuários individuais permanecem como estavam. Se a correção também se aplicar a uma evolução individual, registre um adendo naquele prontuário.
6. Se alguém salvar antes em outro computador, use **Revisar histórico e manter rascunho**. Confira o texto recém-registrado antes de enviar novamente. O rascunho fica apenas na tela. Se a conexão cair durante um envio, tente novamente sem mudar o conteúdo nem sair da tela.

O recurso atende sessões de 2 a 30 participantes, com duração de 1 a 720 minutos. Esses limites são do aplicativo. Agenda, faltas, faturamento, presença de cofacilitadores e autorizações não são atualizados automaticamente. O registro coletivo com seus adendos permanece no banco da origem e no respectivo backup. A migração inicial v3 inclui as entradas individuais de prontuário. Não há sincronização do registro coletivo com o celular.

## Metas terapêuticas e evolução

O [guia do Ministério da Saúde para o Projeto Terapêutico Singular na Rede de Cuidados à Pessoa com Deficiência](https://bvsms.saude.gov.br/bvs/publicacoes/guia_orientacao_projeto_terapeutico_deficiencia.pdf#page=80) orientou a escolha de prioridades da pessoa, objetivos e revisões. O fluxo é compartilhado entre especialidades. A equipe define o indicador e avalia a evolução sem classificação automática.

1. Use o modelo **Plano terapêutico compartilhado** para documentar o contexto do cuidado. Em **Prontuário → Acompanhamento deste paciente → Nova pendência**, escolha **Meta terapêutica** para acompanhar cada objetivo. O texto do plano e as metas são registros independentes.
2. Informe a data de pactuação, o objetivo, a prioridade da pessoa, o indicador, o ponto de partida, o resultado esperado, as ações combinadas, o responsável e o prazo de revisão. Exemplo fictício de indicador é o número de participações por semana em uma atividade escolhida pela pessoa.
3. O responsável usa **Reavaliar meta** para registrar o observado, classificar a evolução, pactuar ajustes e definir a próxima data. A equipe pode mudar o prazo ou o responsável sem criar uma nova avaliação. Para comparar os resultados, abra **Histórico**. A tabela começa no ponto de partida e inclui somente avaliações intermediárias e finais.
4. Em **Encerrar meta**, registre o desfecho, inclusive se o objetivo tiver sido atingido apenas em parte ou não tiver sido atingido. Se o objetivo ou o critério de avaliação mudar, encerre a meta com a justificativa e crie a sucessora. Um cancelamento fica registrado separadamente.
5. Em **Pendências da equipe → Situação → Painel de metas**, consulte as metas sem avaliação, atrasadas ou por resultado mais recente. O filtro de responsável vale para o painel inteiro. Os grupos podem se sobrepor. Uma meta com melhora pode ter revisão atrasada.

A cópia v3 transfere as metas e suas avaliações ao portal. O histórico fica acessível à equipe vinculada com permissão de prontuário. A tabela é para consulta interna e não é impressa com a página.

## Exames e comunicação de resultados

O [guia SAFER sobre acompanhamento de resultados](https://healthit.gov/wp-content/uploads/2025/06/SAFER-Guide-8.-Test-Results-Reporting-Final.pdf#page=24) orientou a separação entre receber, revisar e comunicar. É uma referência de desenho do fluxo. A clínica define as atribuições profissionais e seus canais de comunicação.

1. Em **Prontuário → Acompanhamento deste paciente → Nova pendência**, selecione **Exame e resultado**. Registre um exame por pendência, com finalidade, data da solicitação, responsável e prazo de acompanhamento.
2. Quando o laudo chegar, o responsável usa **Registrar recebimento**. Confira a identificação, indique a origem e a referência para localizar o documento e registre a data de recebimento. A referência é textual. Guarde o laudo no repositório de documentos autorizado.
3. Em **Registrar revisão**, o responsável registra a data, avaliação e conduta. O sistema conserva a autoria da revisão mesmo se a comunicação for reatribuída. Um laudo retificado antes do encerramento exige **Registrar laudo retificado** e nova revisão. A versão anterior permanece no histórico.
4. Use **Registrar comunicação** após o contato, identificando destinatário, canal, data e orientações. Se a comunicação não ocorrer, use **Registrar tentativa sem comunicação**. Informe data, canal, impedimento, próxima ação e data do novo contato. Se já acionou uma equipe ou um profissional, identifique quem foi acionado. Evite copiar telefone e endereço para o texto. A tentativa mantém a pendência aberta, com o mesmo responsável e prazo. Após o encerramento, registre eventuais retificações em novo acompanhamento com referência ao anterior.
5. Em **Pendências da equipe → Situação → Painel de exames**, confira os exames sem resultado, aguardando revisão ou com comunicação pendente. O atraso usa o prazo da pendência e pode coincidir com qualquer etapa em aberto. Os exames anteriores a esse fluxo aparecem em **Formato anterior**, sem datas ou revisões presumidas.
6. Confira **Contato previsto até hoje** para retomar os contatos pendentes. **Última tentativa com equipe acionada** mostra os exames abertos cuja tentativa mais recente registra o acionamento. Isso não confirma o recebimento pela equipe nem transfere a responsabilidade. Para transferir a tarefa, use **Atualizar ou reatribuir**. Uma retificação mantém as tentativas anteriores no histórico e reinicia a contagem para o novo laudo.

O Healthly não emite requisição assinada, interpreta laudos, envia mensagens ou monitora resultados críticos automaticamente. A equipe precisa seguir os protocolos de comunicação e escalonamento da clínica.

## Encaminhamentos e contrarreferência

A [Linha de Cuidado dos Primeiros 1.000 Dias da SES-MS](https://www.saude.ms.gov.br/wp-content/uploads/2026/11/Linha_de_Cuidado_Primeiros_1000_Dias_revisada_v3-1.pdf#page=24) descreve a comunicação de retorno entre os serviços e a continuidade do cuidado. O Healthly usa essa referência como exemplo de organização do fluxo. As etapas de aceite abaixo são uma escolha do sistema para acompanhamento interno.

1. Em **Prontuário → Acompanhamento deste paciente → Nova pendência**, escolha **Encaminhamento e contrarreferência**. Informe destino, motivo, pergunta clínica, prazo e o profissional da equipe que acompanhará o retorno. Registre apenas o necessário para a equipe vinculada.
2. O responsável escolhe **Assumir acompanhamento** e registra o próximo passo. Se outro profissional passar a acompanhar o encaminhamento, o sistema pede novo aceite. A mudança de prazo com o mesmo responsável mantém o aceite.
3. A equipe usa seus canais institucionais para encaminhar o paciente e obter a resposta. O aceite interno não comprova envio, recebimento nem atendimento externo. Enquanto aguarda, registre contatos e mudanças de prazo em **Atualizar ou reatribuir**.
4. Quem assumiu seleciona **Registrar contrarreferência** e informa a fonte, data de recebimento, síntese do retorno, comunicação à equipe e plano de continuidade. Se precisar agendar outra ação, crie uma nova pendência com responsável e prazo. Um cancelamento exige justificativa e permanece no histórico.
5. Em **Pendências da equipe → Situação → Painel de encaminhamentos**, consulte os casos sem aceite, aguardando resposta, atrasados, com contrarreferência ou cancelados. O filtro de responsável também vale no painel. O grupo **Formato anterior** identifica encaminhamentos criados como texto livre, que conservam o fluxo anterior.

O painel reúne as páginas abertas e encerradas da equipe vinculada, sem corte por período. Cada tarefa conta uma vez no total. Uma tarefa pode aparecer em mais de um grupo. Por exemplo, um caso sem aceite também pode estar atrasado. As consultas ocorrem em sequência. Atualize a lista para conferir alterações simultâneas. Não há envio automático de dados a terceiros.

## Acompanhar o plano entre atendimentos

O [guia do Ministério da Saúde sobre projeto terapêutico singular](https://bvsms.saude.gov.br/bvs/publicacoes/guia_orientacao_projeto_terapeutico_deficiencia.pdf#page=81) orientou a divisão de responsabilidades e a reavaliação do plano.

1. Em **Prontuário**, selecione o paciente e abra **Acompanhamento deste paciente**. Registre o objetivo, o prazo e quem vai acompanhar o retorno, exame, encaminhamento, devolutiva ou revisão.
2. Abra **Pendências da equipe** para consultar os pacientes vinculados. Use **Minhas pendências** para ver as suas. A data de referência é a do dispositivo. Atualize a lista para ver mudanças de outros PCs.
3. Combine **Vencimento a partir de** e **Vencimento até** ou use um atalho. **Até ontem** com **Em aberto** mostra atrasos. **Hoje** inclui apenas o dia atual. **Próximos 7 dias** começa amanhã. **Todos os prazos** remove o intervalo. A fila e os painéis usam o vencimento da versão atual, inclusive para tarefas encerradas. A abertura do histórico mostra todas as versões, mesmo com prazos fora do filtro.
4. Em **Situação**, escolha **Abertas com responsável sem acesso** para revisar as tarefas que ficaram com alguém desativado, desvinculado ou sem permissão para atualizá-las. A lista considera a equipe vinculada e desativa o filtro individual enquanto essa opção estiver selecionada. Use **Atualizar ou reatribuir** para escolher outro profissional elegível e registrar o motivo. A troca de cargo não transfere as pendências automaticamente.
5. Registre o andamento e justifique mudanças de prazo ou responsável. Antes de remover o último vínculo, redistribua as tarefas. Sem profissionais vinculados, ninguém verá a pendência até que o acesso seja restabelecido.
6. Quem assumiu a tarefa registra o resultado e conclui. Para conferir alterações e cancelamentos, abra o histórico. Documente a evolução clínica no prontuário.

Não há avisos automáticos nem monitoramento de urgências. Use os canais imediatos da clínica para situações urgentes. As pendências locais ficam no backup completo do desktop e acompanham a migração inicial v3 para o portal. Não são sincronizadas com o celular.

## Preparar e entregar relatórios

1. No portal, o titular seleciona **Equipe e cargos** e permite **Relatórios clínicos** conforme a função. Conceda também leitura de pacientes e acesso correspondente a prontuários. No desktop, use a conta do profissional clínico. Verifique o registro profissional antes de começar.
2. Em **Prontuários**, escolha o paciente e abra **Meus relatórios clínicos**. Escolha o modelo, confira a orientação por área e preencha solicitante, destinatário, finalidade, local e texto pertinente. O sistema não inclui automaticamente o prontuário nem anotações restritas.
3. Salve a minuta. Use **Criar nova versão** para corrigir antes da entrega. O histórico preserva as anteriores. A revisão é feita pelo autor. No modelo multiprofissional, identifique cada contribuição e colha as validações e assinaturas necessárias fora do sistema.
4. Depois de revisar, **Imprimir minuta** solicita uma cópia identificada como sem assinatura. O sistema registra a solicitação mesmo se a impressão for cancelada. Conclua a emissão e a assinatura em fluxo habilitado para a profissão. Proteja a impressora, a fila de impressão e os arquivos locais.
5. Após a entrega, registre quem recebeu, a autorização, o meio, a data, a devolutiva e onde estão guardados a via assinada e o comprovante. O Healthly guarda a referência declarada pelo profissional. Não envia arquivos ao destinatário. Use o [manual do CFP](https://site.cfp.org.br/wp-content/uploads/2025/11/Manual_Orientativo.pdf) e as referências da categoria na tabela abaixo.

Os relatórios dessa área são do autor. Eles ficam nos backups completos. Os relatórios do desktop não são enviados ao celular ou na migração inicial para o portal. Modelos preenchidos diretamente como evolução permanecem no prontuário compartilhado. Não há acesso excepcional, coassinatura nem transferência automática de guarda.

## Matriz de uso e referências

| Área | Registro no Healthly | Limite ou controle externo |
| --- | --- | --- |
| Psicologia e psicoterapia | Avaliação, sessão, devolutiva, relatório, laudo e parecer. Registre o mínimo necessário para a equipe. | Preserve material privativo e protocolos de testes em ambiente restrito. Consulte [CFP 1/2009](https://satepsi.cfp.org.br/docs/ResolucaoCFP0012009.pdf), [manual de documentos](https://site.cfp.org.br/wp-content/uploads/2025/11/Manual_Orientativo.pdf) e [SATEPSI](https://satepsi.cfp.org.br/faq.cfm). |
| Medicina e psiquiatria | Anamnese, exame, hipóteses, estado mental, riscos e proteção, conduta, revisão de medicamentos e relatório circunstanciado. | Confira identificação, consentimento para divulgação, indicação de diagnóstico e assinatura segundo o [Código de Ética Médica](https://portal.cfm.org.br/images/PDF/cem2019.pdf), [CFM 2.057/2013](https://sistemas.cfm.org.br/normas/arquivos/resolucoes/BR/2013/2057_2013.pdf) e [CFM 2.381/2024](https://sistemas.cfm.org.br/normas/arquivos/resolucoes/BR/2024/2381_2024.pdf). |
| Fonoaudiologia | Anamnese, comunicação, audição, deglutição, avaliação, terapia, intercorrências, parecer, laudo e relatório. | Conferir campos aplicáveis e assinatura eletrônica admitida pelo [CFFa 777/2025](https://fonoaudiologia.org.br/resolucoes/resolucoes_html/CFFa_N_777_25.htm) e [CFFa 645/2021](https://www.fonoaudiologia.org.br/resolucoes/resolucoes_html/CFFa_N_645_21.htm). |
| Nutrição | Triagem de risco, história alimentar, antropometria, exames, diagnóstico, plano alimentar e retorno. | Completar identificação e avaliação conforme o contexto. O profissional define as necessidades e as porções. Veja [CFN 594/2017](https://cfn.org.br/wp-content/uploads/resolucoes/DOU_593.pdf#page=2). |
| Enfermagem | Consulta, evolução, anotação e checagem conforme a categoria profissional. | Conferir cadastro e supervisão. Não há validação automática de inscrição ou assinatura. Veja [Cofen 736/2024](https://www.cofen.gov.br/wp-content/uploads/2024/01/Resolucao-736-2024.pdf). |
| Fisioterapia e terapia ocupacional | Função, participação, ambiente, objetivos, prognóstico, técnicas, adaptação e reavaliação. | Validar campos e guarda segundo [COFFITO 414](https://www.coffito.gov.br/nsite/?p=3177) e [415](https://www.crefito13.org.br/public/legislacoesarquivos/resolucao_415_12.pdf). |
| Odontologia | Elemento, face, exame, opções terapêuticas, consentimento, procedimentos e intercorrências. | Odontograma por evento. Manter imagens e termos assinados sob guarda da clínica. Veja [manual do CFO](https://prescricao.cfo.org.br/?presc_controle=2025). |
| Farmácia e equipe | Registro de alergia, reação, conciliação, divergências e comunicação. | Não há alertas automáticos de interação, alergia ou dose. Veja [CFF 555](https://www.cff.org.br/userfiles/file/resolucoes/555.pdf) e [protocolo de segurança do Ministério da Saúde](https://www.gov.br/saude/pt-br/composicao/saes/seguranca-do-paciente/publicacoes/protocolos-de-seguranca-do-paciente/protocolo-seguraca-na-prescricao-uso-e-administracao-de-medicamentos.pdf/%40%40download/file). |
| Serviço social, educação física, biomedicina e demais áreas | Rede de apoio, atividade física, registro laboratorial ou modelos comuns de evolução, procedimento, exame, medida e relatório. | Modelos iniciais sujeitos à validação dos responsáveis de cada serviço. Sem emissão de laudo laboratorial ou gestão de amostras. |
| Atendimento remoto | Localização, identificação, consentimento, privacidade, contingência, limitações e continuidade. | A clínica define canal seguro, alternativa presencial e fluxo de urgência. Veja [Lei 14.510/2022](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2022/lei/l14510.htm). |

## Antes de usar dados reais

- **Sigilo.** Defina finalidade, base legal, acesso mínimo, atendimento dos direitos do titular e responsabilidades contratuais conforme a [LGPD](https://planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm). O prontuário é compartilhado entre vinculados autorizados. A área **Minhas anotações restritas** é exclusiva da conta do autor com vínculo clínico e permissão vigentes. Mantenha dados clínicos fora das observações cadastrais e dos documentos administrativos.
- **Documentos.** Minutas e identificação do autor não substituem assinatura eletrônica. Avalie assinatura, certificação, integridade e guarda conforme a profissão e a [Lei 13.787/2018](https://planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13787.htm). Não há descarte automático. Receituários controlados dependem de fluxo próprio conforme a [Anvisa](https://www.gov.br/anvisa/pt-br/assuntos/medicamentos/controlados/sncr/receituario-eletr-onico).
- **Pesquisa.** A busca assistencial e a medida longitudinal atendem ao cuidado. Para estudos com participantes, defina protocolo, revisão ética, minimização, governança e acesso segregado conforme a [Lei 14.874/2024](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2024/lei/l14874.htm). O portal não autoriza reutilização de prontuários nem gera coortes anonimizadas.
- **Operação.** Homologue com dados fictícios, dispositivos separados e restauração testada. Proteja chaves fora da base, configure bloqueio de estação, MFA na camada de acesso e segregação de papéis de banco. Verifique o [guia da ANPD](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/processo-guia-orientativo-sobre-seguranca-da-informacao-para-agentes-de-tratamento-de-pequeno-porte.pdf). Em incidentes, contenha o acesso, preserve evidências e acione o controlador para avaliar risco e [comunicações exigíveis](https://www.gov.br/anpd/pt-br/anpd/canais_atendimento/agente-de-tratamento/comunicado-de-incidente-de-seguranca-cis).
- **Integrações.** Cobranças e recebimentos são internos. Faturamento de convênios exige projeto de [TISS/ANS](https://www.gov.br/ans/pt-br/assuntos/prestadores/padrao-para-troca-de-informacao-de-saude-suplementar-2013-tiss/). Intercâmbio nacional exige mapear modelos, terminologias e homologar com a [RNDS](https://fhir.saude.gov.br/). A versão atual [exporta uma guia de consulta e oferece um conector RNDS de homologação](portal-e-integracoes.md).
