#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
API_DIR=$(CDPATH='' cd -- "$SCRIPT_DIR/../.." && pwd)
. "$SCRIPT_DIR/ops-common.sh"
ENV_FILE=${ENV_FILE:-$API_DIR/.env.compose}
COMPOSE_FILE=${COMPOSE_FILE:-$API_DIR/compose.dev.yaml}
BACKUP_DIR=${BACKUP_DIR:-$API_DIR/.runtime/backups}
BACKUP_MODE=${BACKUP_MODE:-compose}
BACKUP_RETENTION_DAYS=${BACKUP_RETENTION_DAYS:-30}

umask 077
mkdir -p -- "$BACKUP_DIR"

# Disk space check: require at least 2 GiB free
available_kb=$(df --output=avail "$BACKUP_DIR" | tail -1 | tr -d ' ')
if [ "$available_kb" -lt 2097152 ]; then
  echo "erro: espaco insuficiente em disco para backup ($((available_kb / 1024)) MiB livres)" >&2
  exit 1
fi

temp_dir=$(mktemp -d "$BACKUP_DIR/.psicodesk-backup.XXXXXXXX")
trap 'rm -rf -- "$temp_dir"' EXIT
trap 'exit 1' HUP INT TERM
dump=$temp_dir/postgres.dump

case "$BACKUP_MODE" in
  compose)
    [ -f "$ENV_FILE" ] || { echo "arquivo ausente: $ENV_FILE" >&2; exit 1; }
    # shellcheck disable=SC2016
    compose exec -T postgres sh -ec 'pg_dump -Fc --no-owner --no-acl -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$dump"
    [ -s "$dump" ]
    compose exec -T postgres pg_restore --list < "$dump" >/dev/null
    ;;
  external)
    : "${PGSERVICE:?configure um servico libpq para o banco externo}"
    pg_dump -Fc --no-owner --no-acl > "$dump"
    [ -s "$dump" ]
    pg_restore --list "$dump" >/dev/null
    ;;
  *) echo "BACKUP_MODE deve ser compose ou external" >&2; exit 2 ;;
esac

if [ "${VERIFY_BACKUP:-0}" = 1 ]; then
  "$SCRIPT_DIR/verify-restore.sh" "$dump" >&2
fi

# Generate SHA256 checksum for integrity verification
sha256sum "$dump" > "$temp_dir/postgres.dump.sha256"

suffix=.dump
if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
  age -r "$BACKUP_AGE_RECIPIENT" -o "$temp_dir/postgres.dump.age" "$dump"
  dump=$temp_dir/postgres.dump.age
  suffix=.dump.age
fi
name=psicodesk-$(date -u +%Y%m%dT%H%M%SZ)-${temp_dir##*.}$suffix
ln -- "$dump" "$BACKUP_DIR/$name"
printf '%s\n' "$BACKUP_DIR/$name"

# Retention policy: remove backups older than BACKUP_RETENTION_DAYS
find "$BACKUP_DIR" -maxdepth 1 -name 'psicodesk-*.dump*' -type f -mtime "+$BACKUP_RETENTION_DAYS" -delete 2>/dev/null || true
