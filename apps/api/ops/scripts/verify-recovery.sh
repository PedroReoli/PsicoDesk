#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
[[ $# == 2 ]] || { echo "uso: $0 dump.age nome-do-snapshot-s3" >&2; exit 2; }
[[ "$1" == *.dump.age && -f "$1" && -f "$1.sha256" ]] ||
  { echo "informe o dump cifrado e o checksum do cofre" >&2; exit 2; }
[[ "$2" =~ ^[0-9]{8}T[0-9]{6}Z-[[:alnum:]]+$ ]] ||
  { echo "nome do snapshot inválido" >&2; exit 2; }
: "${BACKUP_BUCKET_REMOTE:?configure o remote do cofre de objetos}"
snapshot=${BACKUP_BUCKET_REMOTE%/}/$2
[[ "$(rclone cat "$snapshot.verified")" == verified ]] ||
  { echo "marcador de verificação ausente ou inválido" >&2; exit 1; }

umask 077
temp_dir=$(mktemp -d)
trap 'rm -rf -- "$temp_dir"' EXIT
trap 'exit 1' HUP INT TERM

start=$SECONDS
"$SCRIPT_DIR/verify-restore.sh" "$1"
echo "Tempo de recuperação PostgreSQL: $((SECONDS - start)) s."
start=$SECONDS
rclone copy "$snapshot" "$temp_dir/objects"
[[ -d "$temp_dir/objects" && -n "$(find "$temp_dir/objects" -type f -print -quit)" ]] ||
  { echo "o ensaio precisa de pelo menos um objeto sintético" >&2; exit 1; }
rclone check --download "$snapshot" "$temp_dir/objects"
echo "Tempo de recuperação e conferência dos objetos: $((SECONDS - start)) s."
