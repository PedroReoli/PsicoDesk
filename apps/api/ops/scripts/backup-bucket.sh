#!/bin/sh
set -eu

# Cria um snapshot em um destino rclone crypt separado do bucket operacional.
# O marcador ao lado do snapshot é publicado depois da conferência dos objetos.
: "${BACKUP_BUCKET_SOURCE:?informe o bucket de origem rclone}"
: "${BACKUP_BUCKET_REMOTE:?informe um remote rclone crypt em outro destino}"
for location in "$BACKUP_BUCKET_SOURCE" "$BACKUP_BUCKET_REMOTE"; do
  case "$location" in *:*) ;; *) exit 2 ;; esac
done
[ "$BACKUP_BUCKET_SOURCE" != "$BACKUP_BUCKET_REMOTE" ] || exit 2
marker=$(mktemp -d)
rmdir -- "$marker"
snapshot=${BACKUP_BUCKET_REMOTE%/}/$(date -u +%Y%m%dT%H%M%SZ)-${marker##*.}
rclone copy --immutable "$BACKUP_BUCKET_SOURCE" "$snapshot"
rclone check --download "$BACKUP_BUCKET_SOURCE" "$snapshot"
printf '%s\n' verified | rclone rcat "$snapshot.verified"
printf '%s\n' "$snapshot"
