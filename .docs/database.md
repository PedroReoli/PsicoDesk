# Banco de Dados PsicoDesk

## Schema

### Tabelas

#### `clinics`

```
id uuid PRIMARY KEY
name text NOT NULL CHECK (length(name) BETWEEN 1 AND 160)
status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended'))
created_at timestamptz NOT NULL DEFAULT now()
```

#### `devices`

```
clinic_id uuid NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT
id uuid NOT NULL
name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120)
secret_hash text NOT NULL
scopes text[] NOT NULL
status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked'))
last_seen_at timestamptz
created_at timestamptz NOT NULL DEFAULT now()
PRIMARY KEY (clinic_id, id)
```

#### `device_enrollments`

```
clinic_id uuid NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT
token_hash text NOT NULL
scopes text[] NOT NULL
expires_at timestamptz NOT NULL
created_at timestamptz NOT NULL DEFAULT now()
UNIQUE (clinic_id, token_hash)
```

#### `batches`

```
clinic_id uuid NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT
batch_id uuid NOT NULL
idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128)
schema_version integer NOT NULL CHECK (schema_version BETWEEN 1 AND 100)
origin_device_id uuid NOT NULL REFERENCES devices(id)
target_device_id uuid NOT NULL REFERENCES devices(id)
created_at timestamptz NOT NULL
expires_at timestamptz NOT NULL
received_at timestamptz NOT NULL DEFAULT now()
acknowledged_at timestamptz
content_hash char(64) NOT NULL
signer_public_key text NOT NULL
signature text NOT NULL
encryption_algorithm text NOT NULL DEFAULT 'aes-256-gcm'
key_id text NOT NULL
nonce text NOT NULL
payload_ciphertext bytea NOT NULL
payload_hash char(64) NOT NULL
status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'rejected', 'expired', 'deleted'))
result_hash char(64)
PRIMARY KEY (clinic_id, batch_id)
```

#### `audit_events`

```
id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY
clinic_id uuid NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT
device_id uuid REFERENCES devices(id) ON DELETE SET NULL
action text NOT NULL
resource_type text NOT NULL DEFAULT 'http_request'
result text NOT NULL CHECK (result IN ('success', 'denied', 'failure'))
request_id uuid
metadata jsonb NOT NULL DEFAULT '{}'::jsonb
created_at timestamptz NOT NULL DEFAULT now()
```

## Migrations

- `0001_initial.sql` — schema base
- `0002_device_enrollment_and_batch_cursor.sql` — enrollments + batch cursor
- `0003_audit_queries.sql` inclui o identificador de requisição e os índices de consulta.
- `0004_audit_permissions.sql` retira o escopo de auditoria de credenciais mistas existentes e preserva a clínica na trilha se um dispositivo for excluído.
- `0005_audit_archive_index.sql` indexa horário e ID para a seleção dos eventos antigos.

## Constraints

- **CHECK constraints**: validam domínios (status, scopes, tamanhos)
- **FKs com ON DELETE RESTRICT**: clínica não pode ser deletada se tem dados
- **FK da auditoria**. A exclusão permitida de dispositivo limpa somente `device_id` no evento e preserva `clinic_id`. A operação normal de desligamento do dispositivo usa revogação.
- **UNIQUE constraints**: token_hash único por clínica, batch_id único por clínica

## Índices

- `devices(clinic_id, id)` — PK, usado em toda autenticação
- `batches(clinic_id, status, created_at)` — listagem de batches
- `audit_events(clinic_id, id DESC)` — cursor pagination
- `audit_events(clinic_id, result, id DESC)` — filtro por resultado

## Execução de Migrations

```sh
npm run migrate --workspace @psicodesk/api
```

Migrations usam advisory lock, checksum e transação. Não altere migrations já aplicadas.
