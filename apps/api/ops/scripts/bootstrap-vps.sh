#!/usr/bin/env bash
set -euo pipefail

source_dir=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
action=${1:-}
destination=${2:-/srv/psicodesk-api/ops}
case "$action:$destination:$#" in
  install:/*:1|install:/*:2|check:/*:1|check:/*:2) ;;
  *) echo "uso: $0 {install|check} [/caminho/absoluto/ops]" >&2; exit 2 ;;
esac
[[ "$(realpath -m -- "$destination")" != / ]] || { echo "use um diretório dedicado" >&2; exit 2; }

if [[ "$action" == install ]]; then
  umask 077
  mkdir -p -- "$destination"/{scripts,systemd}
  destination=$(realpath -- "$destination")
  if [[ "$source_dir" != "$destination" ]]; then
    for file in "$source_dir"/scripts/* "$source_dir"/systemd/* "$source_dir"/audit-roles.sql \
                "$source_dir"/{compose.vps.example.yaml,Caddyfile.example,.env.vps.example,.release.env.example}; do
      [[ -f "$file" ]] || continue
      relative=${file#"$source_dir"/}
      pending=$(mktemp "$destination/.install.XXXXXXXX")
      trap 'rm -f -- "$pending"' EXIT
      mode=0644
      [[ ! -x "$file" ]] || mode=0755
      install -m "$mode" -- "$file" "$pending"
      mv -fT -- "$pending" "$destination/$relative"
      trap - EXIT
    done
  fi
  for pair in 'compose.vps.example.yaml compose.vps.yaml' 'Caddyfile.example Caddyfile' \
              '.env.vps.example .env.production' '.release.env.example .release.env'; do
    read -r template config <<< "$pair"
    if [[ ! -e "$destination/$config" && ! -L "$destination/$config" ]]; then
      (set -o noclobber; cat "$source_dir/$template" > "$destination/$config")
    fi
  done
  echo "Estrutura preparada em $destination. Preencha as configurações do ambiente."
  exit 0
fi

failed=0
for command in docker curl flock psql pg_dump pg_restore age rclone; do
  if ! command -v "$command" >/dev/null; then
    printf 'Ferramenta ausente: %s\n' "$command" >&2
    failed=1
  fi
done
for config in compose.vps.yaml Caddyfile .env.production .release.env; do
  if [[ ! -r "$destination/$config" ]]; then
    printf 'Configuração indisponível: %s\n' "$config" >&2
    failed=1
  fi
done
for config in .env.production .release.env; do
  if [[ -f "$destination/$config" ]]; then
    access=$(stat -Lc %a -- "$destination/$config")
    if (( (8#$access & 077) != 0 )); then
      printf 'Restrinja %s ao operador com chmod 600.\n' "$config" >&2
      failed=1
    fi
  fi
done
if (( failed != 0 )); then exit 1; fi
if grep -Eq '^(API_DOMAIN|ACME_EMAIL|DATABASE_URL|JWT_SECRET|DEVICE_SECRET_PEPPER|S3_REGION|S3_BUCKET|S3_ENDPOINT|S3_ACCESS_KEY_ID|S3_SECRET_ACCESS_KEY|SMOKE_BASE_URL|BACKUP_AGE_RECIPIENT)=.*(example\.invalid|replace-me|replace-region|replace-private-bucket|inject-from-secret-manager|inject-a-distinct-secret|age1replace-with)' \
  "$destination/.env.production" "$destination/.release.env"; then
  echo "Preencha os valores de exemplo nos arquivos do ambiente." >&2
  exit 1
fi
docker compose version >/dev/null
docker info --format '{{.ServerVersion}}' >/dev/null
echo "Ferramentas, arquivos e acesso ao Docker conferidos."
