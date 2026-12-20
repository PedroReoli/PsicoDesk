# Gestão e privacidade no Healthly

## Ativação

Esta entrega é do portal compartilhado em `/clinic/`. O aplicativo local continua independente. Para atualizar a VPS, siga [o procedimento de backup e deploy](vps-clinica.md) com a imagem correspondente ao commit publicado. Aplique as migrações pelo processo do projeto antes de iniciar a nova API. A migração `0023_operations.sql` cria a tabela de versões e acrescenta um identificador público às sessões da equipe. O papel de execução precisa das permissões concedidas pelo migrador. Não remova a tabela ao reverter uma versão da aplicação.

## Primeira configuração

1. Entre como titular. Abra **Gestão da clínica → Estrutura** e cadastre salas, serviços, unidades e fornecedores. As unidades são cadastros administrativos. A separação de dados acontece entre clínicas.
2. Em **Equipe e cargos**, configure leitura de pacientes e a permissão **Recepção e espera**. Aplique o escopo por vínculo para limitar os pacientes visíveis. O segundo fator obrigatório por cargo bloqueia o trabalho até a configuração do autenticador. Verifique a recuperação de acesso antes de exigir o fator.
3. Em **Privacidade**, publique um aviso com o canal de contato. O paciente vê o aviso ativo mais recente. Se encerrar esse aviso, outro mais antigo ainda ativo pode voltar a aparecer. Encerre versões obsoletas. Consulte **Leituras do aviso** pelo paciente ou pelo identificador. A leitura registra ciência, sem conceder autorização clínica.
4. Use **Ctrl + K** ou **⌘ + K** para localizar módulos permitidos. Favoritos e recentes ficam na memória da página. A saída ou recarga limpa a seleção.

## Rotina

- **Recepção** permite check-in, início e conclusão do atendimento e lista de espera. A fila consulta o servidor a cada 30 segundos quando visível e sem edição ou filtro. Use Atualizar para conferir imediatamente. Reservas de sala rejeitam intervalos sobrepostos na mesma sala. Expediente e afastamentos são registros administrativos independentes dos horários de consulta.
- **Financeiro** mostra o saldo a receber por vencimento e desconta pagamentos parciais. A participação de vencidos usa o saldo total em aberto como denominador. O fluxo mensal usa o horário do aparelho, a data do recebimento e a baixa de despesas e repasses. Repasses são manuais. Consumir sessões de pacote reduz o saldo sem lançar receita.
- **Estoque** acompanha entradas, saídas, lotes e vencimentos. O alerta de reposição aparece ao atingir o mínimo. Os prazos de revisão e validade aparecem nos cartões a partir de sete dias antes da data.
- **Privacidade** reúne protocolos, incidentes, contatos, responsáveis legais, compartilhamentos e regras de guarda para revisão humana. Confira identidade e vínculo antes de responder. O cadastro de responsável não libera o acesso a contas de terceiros. Registre apenas o necessário. O paciente vê a resposta do protocolo.
- **Auditoria** sinaliza a primeira sequência de cada tipo encontrada nos eventos carregados do mesmo usuário em dez minutos. Os limites iniciais são cinco negativas ou dez eventos de exportação e download bem-sucedidos. Os filtros e a paginação afetam o resultado. Não há monitoramento em segundo plano.
- **Sessões ativas** permite ao titular revogar outra sessão da equipe. Para a sua, use Sair. Para consultar versões de um registro de gestão, abra Histórico. Em conflito de versão, atualize e confira o que mudou antes de repetir a operação.
- **Portal do paciente** em `/clinic/paciente` permite baixar o próprio cadastro em JSON e acompanhar pedidos. A cópia do cadastro não contém o prontuário integral. O manifesto permite atalho em navegadores compatíveis. O portal requer conexão e não instala cache offline de prontuários.

## Integração e limites

Consulte a seção Gestão e privacidade do [Swagger](api.md). A API usa `GET /clinic/api/operations` com filtros opcionais `category` e `history` e `POST /clinic/api/operations` com ações `create`, `update` e `revoke`. Valores são centavos inteiros. Informar a versão vigente e justificar cada alteração. O servidor cifra o conteúdo e registra novas versões. Identificadores, categorias, vínculos e horários ficam disponíveis para as consultas do banco. A listagem de gestão ainda carrega o conjunto autorizado inteiro.

O portal do paciente usa `POST /clinic/api/patient/session` com token próprio e ações `requests`, `privacy`, `acknowledge` e `profileExport`. Concluir um pedido não apaga documentos, transfere arquivos ou modifica o cadastro. As políticas e decisões devem ser revisadas pela clínica. As telas por si só não certificam conformidade.

## Próximas entregas

- **Privacidade e segurança** — anonimização para pesquisa, exportação clínica abrangente com revisão, detecção de acessos suspeitos e exportações em massa, regras de rede e horário, acesso emergencial, marca-d’água e transferência de responsabilidades.
- **Operação e financeiro** — isolamento entre filiais, compras, tabelas por convênio, fechamento de caixa, recorrências, parcelamentos, estornos, DRE, conciliação, rateios automáticos, Pix integrado e NFS-e.
- **Agenda e atendimento** — painel discreto de chamadas, calendário multiprofissional com arraste e recorrência, disponibilidade pública, confirmações por WhatsApp, formulários configuráveis, questionários, reconciliação medicamentosa, integração laboratorial, DICOM e prescrição.
- **Paciente** — recuperação autônoma, segundo fator, gestão de dependentes com autorização, envio de anexos, assinatura de termos, pagamentos e notificações.
- **Comercial e interface** — gestão online de planos e limites, cupons, suporte e comunicados, personalização de marca, widgets, colunas e filtros salvos, rascunhos protegidos e ampliação do tema a todas as telas.
