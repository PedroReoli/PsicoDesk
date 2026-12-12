# @psicodesk/contracts

Tipos TypeScript compartilhados entre desktop, mobile e API.

## Conteúdo

- Interfaces de domínio (`DeviceIdentity`, `BatchMetadata`, `SyncChange`, etc.)
- Contratos de repositório (interfaces para implementações de banco)
- Tipos de erro (`AppError`, `errors` factory)
- Adaptadores de armazenamento (`StorageAdapter`)

## Uso

```ts
import type { DeviceIdentity, Scope } from '@psicodesk/contracts';
```

## Build

```sh
npm run build --workspace @psicodesk/contracts
```
