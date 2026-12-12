#!/usr/bin/env bash
set -euo pipefail

# Deploy da API PsicoDesk em produção.
# Uso: deploy.sh [--dry-run] imagem@sha256:digest
# O digest garante imutabilidade; nunca usa tag mutável.

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
OPS_DIR=$(CDPATH='' cd -- "$SCRIPT_DIR/.." && pwd)
. "$SCRIPT_DIR/ops-common.sh"
. "$SCRIPT_DIR/psql-session.bash"

run_migrations() {
  if [ -n "${MIGRATION_DATABASE_URL:-}" ]; then
    DATABASE_URL=$MIGRATION_DATABASE_URL CLINIC_RUNTIME_ROLE=${CLINIC_RUNTIME_ROLE:-} \
      compose run --rm -T --no-deps -e DATABASE_URL -e CLINIC_RUNTIME_ROLE api node dist/deploy-migrate.js "$@"
  else
    compose run --rm -T --no-deps api node dist/deploy-migrate.js "$@"
  fi
}

dry_run=false
if [ "${1:-}" = --dry-run ]; then dry_run=true; shift; fi
[ "$#" -eq 1 ] || { echo "uso: $0 [--dry-run] imagem@sha256:digest" >&2; exit 2; }
target=$1
require_digest "$target"
if [ -n "${DEPLOY_IMAGE_REPOSITORY:-}" ] &&
  [ "${target%@sha256:*}" != "$DEPLOY_IMAGE_REPOSITORY" ]; then
  echo "imagem de um repositório GHCR fora do escopo" >&2
  exit 2
fi

COMPOSE_FILE=${COMPOSE_FILE:-$OPS_DIR/compose.vps.yaml}
ENV_FILE=${ENV_FILE:-$OPS_DIR/.env.production}
: "${SMOKE_BASE_URL:?informe a URL pública HTTPS da API}"
case "$SMOKE_BASE_URL" in https://*) ;; *) exit 2 ;; esac
[ -f "$COMPOSE_FILE" ] && [ -f "$ENV_FILE" ]
export PSICODESK_ENV_FILE="$ENV_FILE"
export PSICODESK_API_IMAGE="$target"
compose config --quiet
if [ "$dry_run" = true ]; then
  echo "Configuração válida. O deploy verifica a origem do backup antes da migration."
  exit 0
fi

# Lock file via file descriptor 9 impede deploys concorrentes.
# O flock é liberado automaticamente quando o processo termina.
state_dir=${RELEASE_STATE_DIR:-$OPS_DIR/.release-state}
umask 077
mkdir -p -- "$state_dir"
exec 9>"$state_dir/deploy.lock"
flock -n 9 || { echo "outra operação de release em andamento" >&2; exit 1; }

# Registra a imagem anterior para rollback se o deploy falhar.
current=$(compose ps --all --quiet api)
previous=
if [ -n "$current" ]; then
  previous=$(docker inspect --format '{{.Config.Image}}' "$current")
  require_digest "$previous"
fi

# Pull da nova imagem pelo digest.
compose pull api

# Executa migrations. Se for o primeiro deploy e o banco estiver vazio,
# adiciona --require-empty para evitar aplicar migrations em dados existentes.
if [ "${FIRST_DEPLOY_EMPTY_DATABASE:-0}" = 1 ]; then
  [ -z "$previous" ] || { echo "já existe uma instalação" >&2; exit 1; }
  run_migrations --require-empty
else
  : "${PGSERVICE:?configure o serviço libpq de backup}"
  # O lock é visível somente nas conexões ao mesmo banco no mesmo servidor.
  # O dump importa o snapshot desta sessão, inclusive com aliases ou failover de DNS.
  backup_lock=$(od -An -N8 -tx1 /dev/urandom | tr -d '[:space:]')
  open_psql_session psql -XqAt -w -v ON_ERROR_STOP=1 -v "backup_lock=$backup_lock"
  trap close_psql_session EXIT
  trap 'exit 1' HUP INT TERM
  cat >&"$psql_input" <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT pg_export_snapshot()
  FROM pg_advisory_lock(('x' || :'backup_lock')::bit(64)::bigint);
SQL
  if ! read -r -t 15 -u "$psql_output" snapshot ||
    [[ ! "$snapshot" =~ ^[[:xdigit:]]+-[[:xdigit:]]+-[0-9]+$ ]]; then
    echo "Não foi possível iniciar o snapshot PostgreSQL de backup." >&2
    exit 1
  fi

  if [ -n "${MIGRATION_DATABASE_URL:-}" ]; then
    compose run --rm -T --no-deps api node dist/deploy-migrate.js "--verify-backup-lock=$backup_lock"
  fi
  run_migrations "--verify-backup-lock=$backup_lock"
  BACKUP_MODE=external VERIFY_BACKUP=1 BACKUP_SNAPSHOT="$snapshot" "$SCRIPT_DIR/backup-offsite.sh"
  printf 'COMMIT;\n' >&"$psql_input"
  run_migrations "--require-backup-lock=$backup_lock"
  close_psql_session
fi

# Publica e valida com smoke test HTTPS.
if [ -n "$previous" ]; then
  record_image "$state_dir" previous-image "$previous"
fi
if compose up -d --wait --wait-timeout 120 && smoke "$SMOKE_BASE_URL"; then
  record_image "$state_dir" current-image "$target"
  exit 0
fi

# Rollback automático para imagem anterior se o smoke test falhar.
if [ -n "$previous" ]; then
  echo "Publicação falhou. Restaurando a imagem anterior com o schema atual." >&2
  if PSICODESK_API_IMAGE=$previous compose up -d --no-deps --wait --wait-timeout 120 api &&
    SMOKE_CLINIC=0 smoke "$SMOKE_BASE_URL"; then
    record_image "$state_dir" current-image "$previous"
  else
    echo "Rollback exige intervenção" >&2
  fi
fi
exit 1
