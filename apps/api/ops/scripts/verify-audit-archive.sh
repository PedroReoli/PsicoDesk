#!/usr/bin/env bash
set -euo pipefail

: "${AUDIT_ARCHIVE_REMOTE:?configure o destino dos arquivos de auditoria}"
remote=${AUDIT_ARCHIVE_REMOTE%/}
if [ "$#" -gt 1 ]; then
  echo "uso: $0 [nome-do-arquivo.jsonl.age]" >&2
  exit 2
fi

name=${1:-}
if [ -z "$name" ]; then
  checksum_file=$(rclone lsf --files-only --include 'healthly-audit-*.jsonl.age.sha256' "$remote" |
    LC_ALL=C sort | tail -n 1)
  if [ -z "$checksum_file" ]; then
    checksum_file=$(rclone lsf --files-only --include 'psicodesk-audit-*.jsonl.age.sha256' "$remote" |
      LC_ALL=C sort | tail -n 1)
  fi
  name=${checksum_file%.sha256}
fi
if [[ ! "$name" =~ ^(healthly|psicodesk)-audit-[0-9]{8}T[0-9]{6}Z-[[:alnum:]]+\.jsonl\.age$ ]]; then
  echo "arquivo de auditoria confirmado não encontrado ou nome inválido" >&2
  exit 1
fi

expected=$(rclone cat "$remote/$name.sha256")
computed=$(rclone cat "$remote/$name" | sha256sum)
[ "$expected" = "${computed%% *}" ] || { echo "checksum da auditoria divergente" >&2; exit 1; }
printf 'Arquivo de auditoria conferido: %s\n' "$name"
