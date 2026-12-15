# Healthly Desktop

Aplicativo desktop para clínicas multiprofissionais de saúde, desenvolvido com Tauri + React + TypeScript.

## Stack

- **Runtime**: Tauri 2.x (Rust backend + WebView frontend)
- **Frontend**: React 19, TypeScript, Vite
- **UI**: CSS custom properties (design system próprio)
- **Sync**: Protocolo E2E criptografado com Ed25519 + AES-256-GCM via `@healthly/sync-protocol`

## Estrutura

```
apps/desktop/
  src/                        # Frontend React
    features/                 # Módulos de funcionalidade
      auth/                   # Autenticação e sessão
      patients/               # Pacientes
      scheduling/             # Agendamentos
      clinical-records/       # Prontuários clínicos
      charges/                # Cobranças
      documents/              # Documentos
      uploads/                # Upload de arquivos
      settings/               # Configurações
    lib/                      # Utilitários compartilhados
  src-tauri/                  # Backend Rust
    src/
      sync/                   # Motor de sincronização
      commands/               # Comandos Tauri expostos ao frontend
      infrastructure/         # Acesso ao SQLCipher e backups
```

## Execução

```sh
npm ci --include=dev
npm run dev:desktop
```

## Segurança

- Nenhum dado clínico em texto claro trafega pela rede
- Todos os dados são cifrados pelo cliente antes do envio
- Chaves privadas nunca saem do dispositivo
- Sincronização é E2E: a API transporta envelopes opacos

## Auditoria e recuperação

Proprietário e administrador podem consultar **Auditoria deste computador** em Configurações. A lista permite filtrar pelo resultado e registra cada consulta. A lista exibe ação, responsável, horário e resultado.

A cópia interna contém o banco local. Exporte um backup portátil cifrado para incluir os arquivos de documentos e ensaiar a recuperação em outro perfil Windows. Guarde a frase secreta e uma cópia do arquivo fora do computador. A restauração pausa o envio e exige novo login. Se a troca portátil for interrompida, reabra o aplicativo para recuperar banco e documentos. [Roteiro de verificação](../../.docs/verification-handoff.md#desktop-backup-e-fila)

## Build

```sh
npm run build --workspace @healthly/desktop
npm run tauri build --workspace @healthly/desktop
```
