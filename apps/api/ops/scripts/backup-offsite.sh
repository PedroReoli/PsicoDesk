#!/bin/sh
set -eu

# Copia o dump cifrado e publica o checksum depois de conferir o arquivo remoto.
# A saída padrão contém o caminho local do dump para automações.
SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
: "${BACKUP_REMOTE:?informe o destino remoto rclone, por exemplo cofre:psicodesk/postgres}"
: "${BACKUP_AGE_RECIPIENT:?informe o destinatário age}"
case "$BACKUP_REMOTE" in
  *:*) ;;
  *) echo "use um remote configurado no rclone" >&2; exit 2 ;;
esac
retention_days=${BACKUP_RETENTION_DAYS:-30}
case "$retention_days" in
  ''|*[!0-9]*) echo "BACKUP_RETENTION_DAYS deve ser um inteiro positivo" >&2; exit 2 ;;
esac
[ "$retention_days" -gt 0 ] || exit 2

dump=$(BACKUP_MODE=${BACKUP_MODE:-external} "$SCRIPT_DIR/backup-postgres.sh")
rclone copyto --immutable "$dump" "${BACKUP_REMOTE%/}/${dump##*/}"
rclone check --download --one-way --include "/${dump##*/}" "$(dirname -- "$dump")" "$BACKUP_REMOTE" >&2
rclone copyto --immutable "$dump.sha256" "${BACKUP_REMOTE%/}/${dump##*/}.sha256"
# Retenção no disco local só depois da publicação e da verificação do novo dump.
find "$(dirname -- "$dump")" -maxdepth 1 -type f \
  \( -name 'psicodesk-*.dump.age' -o -name 'psicodesk-*.dump.age.sha256' \) \
  -mtime "+$retention_days" -delete
printf '%s\n' "$dump"
