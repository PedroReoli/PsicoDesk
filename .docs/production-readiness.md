# Prontidão de produção

Este documento separa o que é comprovado localmente do que depende de ambiente, fornecedor ou aceite externo. Ele não substitui homologação clínica, jurídica ou operacional.

## Arquitetura validada

- O desktop é local-first: com a sincronização desabilitada, pacientes, agenda, prontuário, financeiro, documentos, relatórios, usuários, auditoria e backups não dependem da API ou do mobile.
- Desktop e mobile produzem e consomem o contrato canônico de `/v1/batches`, com AES-256-GCM para conteúdo, Ed25519 para assinatura, cursor de leitura e ACK idempotente.
- A API de sincronização em `/v1` autentica clínica e dispositivo, transporta envelopes opacos e fornece tickets WebSocket efêmeros. Ela não recebe chaves privadas, a chave simétrica de sincronização nem conteúdo clínico legível.
- O portal em `/clinic/` usa sessões de equipe e processa o conteúdo clínico no servidor. Proteja o acesso ao servidor, ao PostgreSQL, aos backups e à chave de dados da clínica. Confira a [separação dos fluxos](architecture.md) antes de ativá-lo.
- O mobile mantém chaves no SecureStore, projeções cifradas no SQLite e aplica inbox/projeção antes de emitir o ACK estável.
- Na inicialização de uma instalação existente, preserve a pasta de dados inteira. Se faltar `database-key.dpapi` com o banco ou uma restauração pendente, o aplicativo interrompe a abertura. Não apague nem substitua os arquivos originais. Recupere a chave correspondente no perfil Windows original ou valide uma cópia portátil em uma instalação separada.
- O teste Windows `dpapi_reopens_sqlcipher_and_rejects_invalid_key_material` usa uma pasta temporária para criar e reabrir a base e rejeitar uma chave de comprimento incorreto ou um arquivo inválido. A validação em outra máquina com a cópia portátil continua necessária.
- O desktop mantém banco SQLCipher e segredos protegidos por DPAPI, permite recuperação do Owner por código descartável e exporta backup portátil cifrado por senha independente da máquina.

## Evidência e limitações

| Afirmação                     | Evidência local                                                 | Estado                            | Limitação                                                 |
| ----------------------------- | --------------------------------------------------------------- | --------------------------------- | --------------------------------------------------------- |
| Protocolo compartilhado       | Testes do pacote `sync-protocol` e testes dos clientes          | Validado em código                | Sem teste em rede pública                                 |
| Mobile conversa com API       | Testes E2E HTTP contra Fastify real em porta efêmera            | Validado localmente               | Sem aparelho físico/iOS                                   |
| Desktop conversa com API      | Testes do cliente, autenticação, batches, ACK e ticket realtime | Validado localmente               | Integração instalada e assinada em Windows a homologar    |
| Desktop funciona sem internet | Sync opt-in e fluxos locais cobertos pelo backend Rust          | Validado localmente               | Homologação instalada ainda depende do Windows de destino |
| Continuidade de dados         | Backup interno, rollback e backup portátil cifrado              | Validado por testes automatizados | Exige rotina off-site do cliente                          |
| Distribuição Windows          | Workflow gera MSI e NSIS e verifica a assinatura e instalação   | Automação configurada             | Execução requer certificado e runner Windows              |
| Mobile nativo                 | Workflow compila APK debug e aplicativo iOS para simulador      | Automação configurada             | Homologação física e assinatura de distribuição pendentes |
| VPS e cofre                   | Ensaios locais PostgreSQL, S3 compatível, arquivo e rollback    | Gates reproduzíveis               | Deploy, restauração e alerta ainda dependem de staging    |
| Uso clínico real              | Regras de acesso, auditoria, imutabilidade e recorte móvel      | Homologação pendente              | Aceite da clínica e validação de campo                    |

## Checklist do primeiro cliente local

1. Instalar em um Windows dedicado e manter a sincronização desabilitada até a infraestrutura remota ser homologada.
2. Criar o Owner e um segundo administrador operacional; conferir papéis e permissões de todos os usuários.
3. Gerar o código de recuperação do Owner, guardar fora do computador e confirmar que ele não ficou salvo em texto legível no aplicativo.
4. Exportar um backup portátil com senha forte, armazená-lo em mídia ou cofre externo e ensaiar a restauração em ambiente separado.
5. Executar o fluxo de aceite: paciente, agenda, prontuário/adendo, financeiro, documento, relatório, backup e restauração.
6. Registrar formalmente o aceite do risco de instalador sem assinatura Authenticode ou adquirir um certificado antes da distribuição.
7. Obter revisão clínica, LGPD e jurídica antes de cadastrar dados reais.

## Rollback

O desktop valida o backup portátil e prepara os arquivos cifrados antes de trocar o conteúdo ativo. A sincronização precisa estar fora de um ciclo em andamento para iniciar a restauração. Um registro pendente indica qual cópia interna e qual diretório de documentos devem ser recuperados se o processo interromper a troca. O aplicativo verifica esse registro ao reiniciar e recupera os dados antes de iniciar os comandos da interface. A restauração concluída encerra as sessões locais. Para uma atualização de versão, preserve uma cópia portátil externa e mantenha o instalador anterior até concluir o aceite. [Roteiro de verificação](verification-handoff.md)
