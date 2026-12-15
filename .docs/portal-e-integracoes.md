# Área do paciente e intercâmbio clínico

## Publicação

Estas funções vivem na API da clínica compartilhada. O desktop offline continua independente. Siga o [procedimento de implantação na VPS](vps-clinica.md) com uma cópia recuperável, a mesma chave clínica e a imagem nova. A migration 0022 cria a conta do paciente, as mensagens e os relatórios assinados. Execute o migrador com o papel de runtime configurado para aplicar os privilégios. Confira a disponibilidade de OpenSSL 3 no ambiente da API e de espaço temporário privado. O Compose de referência já monta /tmp em memória.

Após atualizar, confira a página `/clinic/paciente`, o login da equipe e o Swagger em `/documentation` quando habilitado. Faça a primeira verificação com uma clínica e pessoas fictícias. Se precisar reverter a imagem, preserve as tabelas e a chave. Revogue as sessões de pacientes no banco antes de restaurar cópias antigas para que credenciais antigas não voltem a funcionar.

## Acesso do paciente

1. O titular abre **Pacientes → Portal do paciente**, verifica a identidade e escolhe **Ativar portal**. O reset emite outro identificador e encerra a sessão anterior. Entregue o endereço HTTPS e o identificador por um canal verificado e o código por outro. O código aparece uma vez, por até dois minutos na tela, e vale por 24 horas.
2. Em `/clinic/paciente` a pessoa informa o identificador, cria uma senha de 12 a 128 caracteres e fornece o código. No próximo login use só o identificador e a senha. **Revogar acesso** encerra a conta. A reativação mantém o histórico do cadastro. Confirme a identidade novamente.
3. O resumo mostra contato e próximo horário. Agenda, cobranças e pagamentos têm páginas de 50 itens por ordem de cadastro. **Confirmar presença** verifica paciente, horário, situação e versão no servidor. Pedidos de remarcação, cancelamento, novos horários e correções ficam em **Mensagens** e aguardam a ação da clínica. O convite privado para escolher horários alternativos e o convite de vídeo continuam disponíveis separadamente.
4. O titular abre **Pacientes → Pedidos sem resposta**. A fila mostra até 100 conversas ativas cuja última mensagem veio do paciente. A resposta retira a conversa da fila. A tela apresenta as últimas 50 mensagens. Este canal não é monitorado para urgências.
5. O paciente pode consultar os relatórios explicitamente liberados. A área não apresenta notas da equipe, dados de outros pacientes, prontuário integral nem anexos internos. O acesso é individual. Representação por responsável, delegação e acesso de menores precisam de fluxo próprio antes de uso nesses casos.

O servidor mantém uma sessão por conta, com duração de 20 minutos. A página guarda o token apenas em memória. Use **Sair** em dispositivos compartilhados. A sessão do profissional não autentica um paciente. Mensagens e documentos são cifrados com o contexto do paciente. A auditoria registra ações e identificadores, sem corpo da mensagem, senha ou conteúdo do relatório.

## Assinatura destacada do relatório

A implementação confere a integridade do JSON revisado e vincula o certificado ao autor por uma impressão digital pré-cadastrada. O operador precisa verificar identidade, habilitação, cadeia de confiança, validade e revogação por um procedimento externo antes de cadastrar e manter o certificado. A API verifica o período do certificado e o vínculo configurado. Não implementa consulta de revogação, carimbo de tempo, política ICP-Brasil, assinatura de PDF ou emissão de receitas. Não declare conformidade ICP-Brasil nem substitua os processos regulamentados sem validação específica. Consulte o [guia do ITI](https://validar.iti.gov.br/guia-desenvolvedor.html).

1. Em ambiente de teste, obtenha a impressão do certificado público com `openssl x509 -in certificado.pem -noout -fingerprint -sha256`. Remova os separadores hexadecimais. Configure na API `CLINICAL_SIGNER_PINS` como um objeto JSON com chaves `uuid-da-clinica/uuid-do-autor` e valores de 64 dígitos hexadecimais. Use UUIDs em minúsculas. Reinicie a API. Nunca copie a chave privada do profissional para o servidor. Remova imediatamente o vínculo e reinicie a API em caso de comprometimento.
2. No prontuário vinculado, abra **Meus relatórios clínicos** e revise a versão. O destinatário deve coincidir com o nome do paciente usado no documento. **Baixar original para assinatura** gera o JSON. Confira visualmente o arquivo, a finalidade e o SHA-256 exibido.
3. Em estação privada com OpenSSL 3 e chave PEM protegida, execute o comando abaixo. O utilitário não sobrescreve um arquivo existente. Um assinador externo compatível também pode produzir o CMS destacado binário DER em formato .p7s. Não use uma imagem de assinatura.

```sh
npm run assinar -- relatorio.json certificado.pem chave.pem SHA256_EXIBIDO relatorio.p7s
```

4. Selecione o .p7s no mesmo relatório e confirme o destinatário. A API recompõe o JSON da revisão e valida o CMS com o certificado fixado para aquele profissional. O OpenSSL usa arquivos temporários privados removidos ao fim da conferência. Preserve o original byte a byte. O paciente pode baixar os dois arquivos.
5. **Retirar do portal** bloqueia novos downloads. Uma versão substituída ou com entrega registrada também deixa de aparecer. Documentos médicos com diagnóstico exigem autorização vigente no download. Registre separadamente a entrega e a devolutiva aplicáveis. Arquivos já baixados permanecem com o destinatário.

## TISS

Em **Financeiro → Guia TISS**, use uma cobrança ativa e os identificadores do contrato. O valor vem da cobrança. O arquivo contém um lote com uma guia de consulta, versão 4.03.00, e horário de Brasília. O hash MD5 do epílogo cobre os valores concatenados conforme o [componente organizacional da ANS](https://www.gov.br/ans/pt-br/assuntos/prestadores/padrao-para-troca-de-informacao-de-saude-suplementar-2013-tiss/PadroTISS_ComponenteOrganizacional_202605.pdf#page=55). O resumo SHA-256 separado identifica os bytes da exportação.

Baixe e extraia o [componente de comunicação da ANS](https://www.gov.br/ans/pt-br/assuntos/prestadores/padrao-para-troca-de-informacao-de-saude-suplementar-2013-tiss/padrao-tiss-setembro-2026). Mantenha juntos os arquivos do esquema e valide localmente com `xmllint --nonet --noout --schema /caminho/tissV4_03_00.xsd consulta-tiss.xml`. Confira a versão contratual, elegibilidade, autorização, códigos, numeração exclusiva do lote e exigências de assinatura com a operadora. O sistema ainda não controla protocolos, retornos, glosas, envio SOAP, SP/SADT, internação ou odontologia.

## RNDS em homologação

O conector recebe um Bundle FHIR R4 de documento já preparado para o perfil aplicável. A clínica precisa de habilitação de homologação, certificado do estabelecimento, identificador do solicitante e CNS do profissional autorizado. Consulte o [guia de integração](https://fhir.saude.gov.br/pt-BR/integracao.html) e os [cabeçalhos do serviço](https://rnds-guia.saude.gov.br/docs/publico-alvo/ti/conhecer/).

```sh
npm run build --workspace @healthly/api
npm run rnds -- conferir bundle.json
```

O preflight local ou `POST /clinic/api/rnds/preflight` verifica parte da estrutura, identificador BRRNDS, Composition final, perfil declarado, URLs únicas e referências urn:uuid locais. O SHA-256 identifica o JSON serializado para transmissão. A etapa não gera RAC a partir das evoluções e não verifica terminologias, cardinalidades nem todas as regras do perfil. Execute o validador oficial antes do envio.

Use apenas dados fictícios. Para envio deliberado configure no cofre do operador `RNDS_PFX_FILE`, `RNDS_PFX_PASSWORD` e `RNDS_CNS`. Após conferir o documento, defina `RNDS_DADOS_SINTETICOS=SIM` e execute `npm run rnds -- homologar bundle.json SHA256_CONFERIDO`. O comando usa certificado no serviço de autenticação, envia o documento ao ambiente de homologação e exige resposta 201 com localização. Não há destino de produção configurável.

O registro privado em `~/.healthly-rnds` impede repetição no mesmo perfil de operador. Em falha, o estado pendente permanece. Consulte a RNDS pelo identificador de origem antes de decidir por novo envio. Preserve o registro e a evidência da consulta. A trava local não coordena máquinas diferentes. O transporte foi testado com respostas simuladas. A homologação externa está pendente.
