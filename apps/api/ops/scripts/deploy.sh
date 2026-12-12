#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
OPS_DIR=$(CDPATH='' cd -- "$SCRIPT_DIR/.." && pwd)
. "$SCRIPT_DIR/ops-common.sh"

dry_run=false
if [ "${1:-}" = --dry-run ]; then dry_run=true; shift; fi
[ "$#" -eq 1 ] || { echo "uso: $0 [--dry-run] imagem@sha256:digest" >&2; exit 2; }
target=$1
require_digest "$target"

COMPOSE_FILE=${COMPOSE_FILE:-$OPS_DIR/compose.vps.yaml}
ENV_FILE=${ENV_FILE:-$OPS_DIR/.env.production}
: "${SMOKE_BASE_URL:?informe a URL pública HTTPS da API}"
case "$SMOKE_BASE_URL" in https://*) ;; *) exit 2 ;; esac
[ -f "$COMPOSE_FILE" ] && [ -f "$ENV_FILE" ]
export PSICODESK_ENV_FILE="$ENV_FILE"
export PSICODESK_API_IMAGE="$target"
compose config --quiet
if [ "$dry_run" = true ]; then
  echo "Configuração válida. Sequência: pull, backup/restauração de ensaio, migration, publicação e smoke HTTPS."
  exit 0
fi

state_dir=${RELEASE_STATE_DIR:-$OPS_DIR/.release-state}
umask 077
mkdir -p -- "$state_dir"
exec 9>"$state_dir/deploy.lock"
flock -n 9 || { echo "outra operação de release em andamento" >&2; exit 1; }

current=$(compose ps --all --quiet api)
previous=
if [ -n "$current" ]; then
  previous=$(docker inspect --format '{{.Config.Image}}' "$current")
  require_digest "$previous"
  record_image "$state_dir" previous-image "$previous"
fi

compose pull api
set -- node dist/migrate.js
if [ "${FIRST_DEPLOY_EMPTY_DATABASE:-0}" = 1 ]; then
  [ -z "$previous" ] || { echo "já existe uma instalação" >&2; exit 1; }
  set -- "$@" --require-empty
else
  BACKUP_MODE=external VERIFY_BACKUP=1 "$SCRIPT_DIR/backup-offsite.sh"
fi

if [ -n "${MIGRATION_DATABASE_URL:-}" ]; then
  DATABASE_URL=$MIGRATION_DATABASE_URL compose run --rm --no-deps -e DATABASE_URL api "$@"
else
  compose run --rm --no-deps api "$@"
fi

if compose up -d --wait --wait-timeout 120 && smoke "$SMOKE_BASE_URL"; then
  record_image "$state_dir" current-image "$target"
  exit 0
fi

if [ -n "$previous" ]; then
  echo "Publicação falhou. Restaurando a imagem anterior com o schema atual." >&2
  PSICODESK_API_IMAGE=$previous compose up -d --no-deps --wait --wait-timeout 120 api &&
    smoke "$SMOKE_BASE_URL" || echo "Rollback exige intervenção" >&2
fi
exit 1
