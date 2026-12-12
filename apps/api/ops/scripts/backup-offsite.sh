#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
: "${BACKUP_REMOTE:?informe o destino remoto rclone, por exemplo cofre:psicodesk/postgres}"
: "${BACKUP_AGE_RECIPIENT:?informe o destinatário age}"
case "$BACKUP_REMOTE" in
  *:*) ;;
  *) echo "use um remote configurado no rclone" >&2; exit 2 ;;
esac
dump=$(BACKUP_MODE=${BACKUP_MODE:-external} "$SCRIPT_DIR/backup-postgres.sh")
rclone copyto --immutable "$dump" "${BACKUP_REMOTE%/}/${dump##*/}"
rclone check --download --one-way --include "/${dump##*/}" "$(dirname -- "$dump")" "$BACKUP_REMOTE" >&2
printf '%s\n' "$dump"
