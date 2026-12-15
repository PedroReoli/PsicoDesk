# Healthly Mobile

Companion mobile offline-first do Healthly, construído com Expo 58, Expo Router e React Native.

## Execução

1. Copie `.env.example` para `.env.local` e informe a URL HTTPS da API autorizada.
2. Execute `npm ci --include=dev` na raiz do monorepo.
3. Use `npm run dev:mobile` e valide em dispositivo físico com Expo Development Build.

Para gerar a build de desenvolvimento na sua máquina, use `npm run android --workspace @healthly/mobile` com Android SDK e JDK, ou `npm run ios --workspace @healthly/mobile` no macOS com Xcode e CocoaPods. O workflow manual empacota o APK debug e o aplicativo iOS para simulador. Com a build instalada, inicie o Metro pela raiz com `npm run dev:mobile`. [Workflow de homologação](../../.github/workflows/mobile-homologation.yml)

## Perfil do aparelho

No pareamento, selecione o perfil combinado com a clínica. Ele filtra abas, consultas locais e contadores. Essa escolha é feita no próprio aparelho e não autentica um funcionário. Os cargos configurados no portal se aplicam às sessões da clínica no navegador. Não considere o perfil local uma garantia de que o aparelho só recebeu os registros permitidos.

Antes de usar o aparelho, confira o destinatário e o conteúdo autorizado no computador de origem. Na troca de responsável, desprovisione o dispositivo e confira a limpeza do cache. A revogação no servidor não apaga cópias que um aparelho offline já recebeu.

## Segurança e dados

- Tokens são armazenados no `expo-secure-store` e removidos no logout.
- O SQLite contém cache e fila de mutações; logout limpa os dados protegidos.
- O backup automático Android fica desabilitado para não copiar dados clínicos locais; o cache e os payloads da fila também são cifrados individualmente.
- O aparelho pode exigir biometria ou código do sistema ao abrir ou voltar do segundo plano. O app protege a captura de tela e a prévia do seletor de apps durante o pareamento conforme os recursos da plataforma.
- A sincronização pode ter um lembrete diário local com texto genérico. O horário e a permissão são controlados no aparelho.
- O desprovisionamento exige confirmação, limpa dados locais e invalida gravações do pareamento anterior. Se a limpeza ficar incompleta, a tela de entrada permite retomá-la.
- WebSocket usa ticket efêmero, evitando token de acesso na URL.
- Mutações recebem chave de idempotência e permanecem na fila durante indisponibilidade.
- Operações rejeitadas de forma permanente deixam de repetir após um limite e aparecem como pendência que requer atenção, sem salvar a mensagem externa no banco.
- O papel no celular controla a interface. O desktop vincula o pareamento a um usuário local ativo e filtra a entrega por papel e vínculo clínico antes da cifra. A API verifica a identidade, a clínica, as permissões de transporte e o destinatário.

## Contrato esperado da API

O cliente espera os recursos clínicos versionados e os endpoints de autenticação, sincronização, upload e eventos em `apps/api`. A presença do código no monorepo não equivale a deploy: a API precisa ser configurada, publicada e homologada antes da sincronização real.

## Validação pendente

Tipagem, testes unitários, testes HTTP e exportação de bundles fazem parte dos gates do monorepo. Use a build nativa para confirmar biometria, captura de tela, entrega do lembrete e desprovisionamento em aparelho físico. A assinatura para distribuição depende das credenciais da plataforma. [Roteiro de verificação](../../.docs/verification-handoff.md#mobile)
