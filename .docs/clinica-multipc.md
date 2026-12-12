# Clínica Multi-PC

O portal compartilhado fica em `https://seu-dominio/clinic/`. A equipe usa um navegador em cada PC e trabalha na mesma base PostgreSQL. O desktop Windows continua executando os fluxos locais com SQLCipher. A configuração de cargos da clínica compartilhada fica em **Equipe e cargos** no portal.

## Ativar na VPS

Use o [guia da VPS](vps-clinica.md) para preparar a configuração, publicar a imagem e criar a primeira clínica com `deploy-clinica.sh`. O titular usa **Primeiro acesso** para definir a senha. Em **Equipe e cargos**, ele configura as permissões e convida os funcionários.

O portal usa HTTPS e sessão própria. O servidor aplica as permissões a cada operação. Prontuários exigem vínculo clínico, além da permissão no módulo. O titular administra os vínculos na ficha de **Pacientes**. A API compartilhada decifra os dados para aplicar as operações solicitadas. A integração móvel existente usa seu próprio protocolo de sincronização.

## Migrar uma instalação local

1. Faça um backup portátil local. Cadastre na equipe compartilhada os profissionais usando os mesmos nomes de usuário do desktop. Inclua os usuários necessários para preservar a autoria de prontuários, o profissional dos agendamentos e os vínculos históricos.
2. Antes de cadastrar registros no portal, gere o código em **Equipe e cargos → Gerar código de migração**. No desktop, entre como titular e abra **Configurações → Clínica Multi-PC → Migrar cópia local**. Informe o endereço HTTPS e o código do portal.
3. Confira o total importado, abra fichas e documentos de teste e valide a agenda e os vínculos com contas distintas. A transferência é integral, limitada a 24 MiB e 30 mil registros por importação. O desktop preserva a base de origem. Cada PC usa o portal para trabalhar na base compartilhada após a migração.

## Ensaio

Valide com uma clínica sintética. Cadastre uma pessoa na recepção e outra como psicóloga. Faça um agendamento em um PC e confira em outro. Tente agendar dois horários sobrepostos simultaneamente. Reduza a permissão de um cargo e confirme que a mudança vale nas sessões já abertas. Desative uma conta e confirme a revogação do acesso.

A suíte de integração roda com PostgreSQL real pelo script `apps/api/ops/tests/postgres-operations.sh`. Para executá-la isoladamente, aplique as migrations a um banco descartável e defina `CLINIC_TEST_DATABASE_URL` para apontar a ele.
