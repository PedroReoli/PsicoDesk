# @psicodesk/sync-protocol

Schemas, tipos e utilitários de criptografia para o protocolo de sincronização E2E do PsicoDesk.

## Conteúdo

- **Schemas Zod**: validação estrita de envelopes de batch, mudanças de sync, dispositivos e uploads
- **Assinatura canônica**: `batchSigningPayload()` gera a representação UTF-8 para assinatura Ed25519
- **Tipos exportados**: `DeviceScope`, `RegisteredDevice`, `DevicePeer`, `SyncPush`, `SyncChange`, etc.
- **Verificação**: validação de assinatura, hash e estrutura de envelopes

## Protocolo de Sincronização

1. Remetente cria envelope opaco com payload AES-256-GCM
2. Assina campos canônicos com Ed25519
3. API valida origem, destino e permissões
4. Receptor valida assinatura e decifra
5. ACK confirma aplicação ou rejeição

## Escopos de Dispositivo

```
batches:read, batches:write, sync:read, sync:write,
uploads:write, realtime:connect, devices:read, audit:read
```

## Build

```sh
npm run build --workspace @psicodesk/sync-protocol
```
