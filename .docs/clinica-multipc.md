# Clínica Multi-PC

O portal compartilhado fica em `https://seu-dominio/clinic/`. A equipe usa um navegador em cada PC e trabalha na mesma base PostgreSQL. O desktop Windows continua executando os fluxos locais com SQLCipher. A configuração de cargos da clínica compartilhada fica em **Equipe e cargos** no portal.

## Ativar na VPS

Use o [guia da VPS](vps-clinica.md) para preparar a configuração, publicar a imagem e criar a primeira clínica com `deploy-clinica.sh`. O titular usa **Primeiro acesso** para definir a senha. Em **Equipe e cargos**, ele configura as permissões e convida os funcionários.

O portal usa HTTPS e sessão própria. O servidor aplica as permissões a cada operação. Prontuários exigem vínculo clínico, além da permissão no módulo. O titular administra os vínculos na ficha de **Pacientes**. A API compartilhada decifra os dados para aplicar as operações solicitadas. A integração móvel existente usa seu próprio protocolo de sincronização.

## Estações compartilhadas

Antes de aplicar a migração `0020_session_idle.sql`, avise a equipe para salvar o trabalho. A atualização encerra todas as sessões do portal. Aplique também as permissões de execução do migrador para que a API possa atualizar a última atividade.

O portal bloqueia após 15 minutos sem sinal de atividade e exige novo login depois de oito horas mesmo em uso. Digitação, cliques e rolagem sinalizam atividade. A atualização automática da agenda e a simples volta do foco não contam. O portal avisa no último minuto para dar tempo de salvar as alterações. As abas do mesmo navegador compartilham o cookie. Cada computador com login próprio tem seu prazo. Use **Sair** antes de trocar de profissional e bloqueie a estação ao se afastar. Rascunhos na tela podem ser perdidos ao expirar a sessão ou se falhar a comunicação com o servidor.

No desktop local o intervalo é configurável de 1 a 120 minutos, com padrão de 15 minutos e duração máxima de oito horas. O bloqueio também é verificado ao retornar de uma suspensão. Essa atualização não altera o protocolo móvel.

A separação entre os limites de inatividade e de duração total segue o [guia de sessões da OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#automatic-session-expiration). Os tempos são escolhas do Healthly. A [seção 5.2 do NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html#reauth) também descreve o aviso antes do término. Essas referências não conferem certificação ao sistema.

## Verificação em duas etapas

A configuração é individual e opcional no portal, inclusive para o titular. Não altera o login do desktop ou do celular. Mantenha o horário da VPS e do telefone sincronizado.

1. Entre no portal e abra **Segurança da conta**. Informe a senha atual e escolha **Configurar autenticador**.
2. Adicione uma conta por chave manual no aplicativo autenticador. Use TOTP com SHA-1, seis dígitos e período de 30 segundos. Confirme com o código do aplicativo em até dez minutos na mesma sessão. Não envie a chave por mensagem nem a inclua em chamados.
3. Guarde os oito códigos de recuperação em local seguro, separado do dispositivo. A tela os mostra uma vez. A confirmação encerra as sessões. Espere o próximo código do aplicativo para entrar.
4. Se perder o autenticador, entre com a senha e um código de recuperação. Em **Segurança da conta**, use a senha e outro código de recuperação para trocar a chave. Guarde o novo conjunto. Reserve pelo menos dois códigos para esse procedimento. Se tiver o autenticador e estiver com poucos códigos, renove enquanto tiver acesso.

A redefinição da senha pelo titular mantém o segundo fator. Sem aplicativo e sem códigos suficientes, não há desbloqueio automático. A troca ou desativação exige a senha e um fator válido. Não restaure um backup antigo para contornar a verificação. Uma restauração pode reverter o estado de sessões e de códigos já usados. Antes de reabrir o portal após restauração, invalide sessões e revise as credenciais e as trocas de autenticador realizadas depois do backup.

## Migrar uma instalação local

1. Faça um backup portátil local. Cadastre na equipe compartilhada os profissionais usando os mesmos nomes de usuário do desktop. Inclua os usuários necessários para preservar a autoria de prontuários, o profissional dos agendamentos e os vínculos históricos.
2. Antes de cadastrar registros no portal, gere o código em **Equipe e cargos → Gerar código de migração**. No desktop, entre como titular e abra **Configurações → Clínica Multi-PC → Migrar cópia local**. Informe o endereço HTTPS e o código do portal.
3. Confira o comprovante na tela do desktop. A cópia v3 inclui os consentimentos, as revisões de alergias e medicamentos, as medidas com invalidações e o histórico das pendências. O desktop confere os totais por categoria e a quantidade de pendências abertas, concessões, recusas e revogações com a resposta do portal. Uma revisão é um evento, portanto uma única lista pode gerar várias linhas.
4. Abra fichas de teste, compare versões e valide os vínculos com contas distintas. Os logins dos autores e responsáveis devem identificar as mesmas pessoas nas duas bases. O portal exibe os nomes cadastrados na equipe de destino. Importar autoria histórica não concede vínculo nem permissão. Antes de retomar os atendimentos, confira pendências abertas e reatribua as que estiverem sem responsável habilitado. Uma pendência sem equipe vinculada só aparecerá depois de restabelecer um vínculo autorizado.

Em **Auditoria**, o titular pode abrir **Ver eventos desta referência** em um evento de migração ou colar a referência de um consentimento importado em **Buscar referência**. A referência reúne a emissão do código, as rejeições após autenticação, a conclusão e os reenvios da mesma transferência. O código de acesso e o conteúdo dos prontuários ficam fora dessa consulta. Use **Mostrar todos os recursos** para remover o filtro.

Atualize o portal antes do desktop. A migração aceita até 24 MiB, 30 mil registros no conjunto e 30 mil vínculos. A cópia inclui as evoluções individuais de atendimentos em grupo. Os registros coletivos de grupo, as anotações restritas e o histórico de **Meus relatórios clínicos** permanecem no desktop. Confira as decisões e os comprovantes na origem e no portal. Cópias v1 e v2 não incluem consentimentos. Se a clínica já migrou por uma versão anterior, reconcilie essas decisões antes de usar o portal. A sincronização móvel exclui consentimentos. Preserve a origem e o backup protegido. Evite alterações durante a mudança. Depois da migração, use o portal nos PCs da clínica. A cópia é inicial e não mantém as bases sincronizadas.

Se a resposta se perder, repita a mesma cópia com o mesmo código dentro de sua validade. Se os totais divergirem, confira o destino antes de prosseguir. Uma clínica já preenchida não aceita uma segunda carga para complementar uma migração antiga.

## Ensaio

Valide com uma clínica sintética. Cadastre uma pessoa na recepção e outra como psicóloga. Faça um agendamento em um PC e confira em outro. Tente agendar dois horários sobrepostos simultaneamente. Reduza a permissão de um cargo e confirme que a mudança vale nas sessões já abertas. Desative uma conta e confirme a revogação do acesso.

A suíte de integração roda com PostgreSQL real pelo script `apps/api/ops/tests/postgres-operations.sh`. Para executá-la isoladamente, aplique as migrations a um banco descartável e defina `CLINIC_TEST_DATABASE_URL` para apontar a ele.
