# Meta de evolução do Healthly

O objetivo é atender clínicas brasileiras multiprofissionais e profissionais autônomos, preservando o desktop local e a opção de trabalho simultâneo em uma clínica compartilhada. Este documento reúne o escopo clínico e os acréscimos pedidos para a mesma meta.

## Critérios de entrega

- Pesquisar práticas de atendimento por profissão e conferir a aplicação nos fluxos reais de medicina, psiquiatria, psicologia, psicoterapia, fonoaudiologia, nutrição e demais áreas de saúde. Incluir registros, pesquisa, relatórios, documentos, acompanhamento, equipe, cargos por clínica, segurança, auditoria e APIs. Registrar as fontes, as limitações e os testes.
- Revisar toda a experiência visual do desktop, portal e aplicativo móvel. Unificar cores, contraste, tipografia, navegação, formulários, tabelas, erros, estados vazios, carregamento e uso por teclado. Aplicar animações diretas e breves, com suporte a redução de movimento. Validar responsividade e fluxos críticos.
- Oferecer comandos fáceis para administração, diagnóstico, implantação, atualização, reversão, cópias, restauração e segurança. Documentar pré-requisitos e verificar os scripts com dados de teste, sem expor segredos.
- Documentar no Swagger todas as operações HTTP da clínica e de sincronização, incluindo autenticação, permissões, parâmetros, corpos, modelos, exemplos, respostas, falhas, concorrência e paginação quando aplicáveis. Testar a cobertura do documento gerado.
- Separar as entregas em vários commits temáticos com mensagens descritivas. Preservar o histórico existente e manter dados reais, credenciais e artefatos locais fora do Git.

## Referências de trabalho

Consulte o [manual clínico](cuidado-multiprofissional.md), o [contrato do portal](api-clinica.md), a [operação](operations.md) e o [guia de implantação](vps-clinica.md). Cada frente permanece aberta até ser implementada e verificada.
