# Meta de evolução do Healthly

O objetivo é atender clínicas brasileiras multiprofissionais e profissionais autônomos, preservando o desktop local e a opção de trabalho simultâneo em uma clínica compartilhada. Este documento reúne o escopo clínico e os acréscimos pedidos para a mesma meta.

[Entregas e pendências de gestão, segurança e UX](gestao-e-privacidade.md)

## Critérios de entrega

- Pesquisar práticas de atendimento por profissão e conferir a aplicação nos fluxos reais de medicina, psiquiatria, psicologia, psicoterapia, fonoaudiologia, nutrição e demais áreas de saúde. Incluir registros, pesquisa, relatórios, documentos, acompanhamento, equipe, cargos por clínica, segurança, auditoria e APIs. Registrar as fontes, as limitações e os testes.
- Revisar toda a experiência visual do desktop, portal e aplicativo móvel. Unificar cores, contraste, tipografia, navegação, formulários, tabelas, erros, estados vazios, carregamento e uso por teclado. Aplicar animações diretas e breves, com suporte a redução de movimento. Validar responsividade e fluxos críticos.
- Oferecer comandos fáceis para administração, diagnóstico, implantação, atualização, reversão, cópias, restauração e segurança. Documentar pré-requisitos e verificar os scripts com dados de teste, sem expor segredos.
- Documentar no Swagger todas as operações HTTP da clínica e de sincronização, incluindo autenticação, permissões, parâmetros, corpos, modelos, exemplos, respostas, falhas, concorrência e paginação quando aplicáveis. Testar a cobertura do documento gerado.
- Separar as entregas em vários commits temáticos com mensagens descritivas. Preservar o histórico existente e manter dados reais, credenciais e artefatos locais fora do Git.

## Referências de trabalho

Consulte o [manual clínico](cuidado-multiprofissional.md), o [contrato do portal](api-clinica.md), a [operação](operations.md) e o [guia de implantação](vps-clinica.md). Cada frente permanece aberta até ser implementada e verificada.

## Verificação e trabalho pendente

| Área | O que foi exercitado | O que ainda depende de validação ou implementação |
| --- | --- | --- |
| Clínica | Prontuário, vínculos, permissões, relatórios e protocolos de pesquisa em PostgreSQL temporário | Homologação dos modelos por cada equipe e especialidade. Pesquisa registra decisões externas, sem inclusão de participantes ou exportação de coortes |
| Interfaces | Busca por cargo e teclado, componentes do portal, acesso em cinco larguras e sete pares de cores | Inspeção visual dos fluxos autenticados, teclado e leitores de tela nos ambientes de uso |
| Desktop | Interface compilada, cargos por módulo, cadastro com cargo, revogação de pareamento e testes Rust com SQLCipher em ambiente isolado | Instalar e testar o pacote Windows, DPAPI e restauração em outra máquina |
| Celular | Exportação dos pacotes JavaScript de Android e iOS, permissões locais e integração com Fastify | Homologar em aparelhos físicos, incluindo bloqueio, perda de rede e troca de responsável. O perfil local não substitui o cargo do portal |
| API | Contrato OpenAPI 3.0.3 validado, exemplos de entrada conferidos com os schemas | Exemplos reais de integração em ambiente de teste e maior detalhamento das respostas com campos variáveis |
| Operação | Testes de publicação e reversão simuladas, arquivo de auditoria e recuperação de cópia cifrada | Ensaiar com a infraestrutura da clínica, armazenamento externo e monitoramento antes de inserir dados reais |

Consulte [prontidão de produção](production-readiness.md) e [limites dos documentos clínicos](cuidado-multiprofissional.md). Consulte também os [limites da assinatura, do TISS e da RNDS](portal-e-integracoes.md).

## Ampliação da entrega comercial e das interfaces

- [x] Orientações por cargo na visão geral do desktop e nos módulos do portal, com teste de teclado.
- [x] Guia de manutenção, build e deploy para agentes em [AI.md](../AI.md).
- [x] Gestão comercial independente do banco clínico, mensalidades com baixa manual, painel exportável e licença de serviço assinada para ativação offline.
- [x] Painel comercial interativo no terminal com confirmação de ações.
- [x] Stripe Checkout mensal com criação, reuso e expiração validados na Stripe em modo de teste. Conciliação de faturas com respostas simuladas.
- [x] Conferir estornos, disputas e divergências na emissão de novas licenças, com testes simulados.
- [x] Separar parcelas recebidas, saldo aberto e atraso no financeiro local, com prévia de quitação e verificação de valores.
- [ ] Homologar pagamento, renovação e estorno na Stripe e gerenciar benefícios contratados.
- [x] Confirmação online pelo paciente com escolha entre horários autorizados, proteção contra conflitos e revogação.
- [x] Preferência de WhatsApp, prévia com envio manual e teleconsulta com sala externa do Google Meet.
- [x] Portal individual com agenda, financeiro, solicitações, respostas e relatórios liberados.
- [ ] Acesso por representantes, consulta aberta de disponibilidade, envio automático por provedor e homologação de vídeo com a clínica.
- [x] Atualizador opcional, verificação de versão e geração de manifesto assinado.
- [ ] Distribuição nativa, instalação de atualização assinada e recuperação em estações de teste.
- [x] Assinatura CMS de relatório revisado com certificado fixado por autor, guia TISS de consulta e conector de homologação RNDS para Bundle pronto.
- [ ] Política de assinatura qualificada, demais guias e retorno de operadoras, modelos clínicos e homologação RNDS, ampliação dos protocolos de pesquisa e exemplos de integração da API.
- [ ] Revisão visual guiada de cada fluxo restante, incluindo aplicativo móvel e cenários de erro.
