#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
OPS_DIR=$(CDPATH='' cd -- "$SCRIPT_DIR/.." && pwd)
. "$SCRIPT_DIR/ops-common.sh"

usage() {
  cat <<'USAGE'
Uso:
  deploy-clinica.sh preparar [/caminho/absoluto/ops]
  deploy-clinica.sh conferir imagem@sha256:digest
  deploy-clinica.sh publicar [--primeiro-deploy] imagem@sha256:digest
  deploy-clinica.sh criar-clinica "Nome da clínica" "Nome do titular" usuario
  deploy-clinica.sh seguranca
  deploy-clinica.sh versoes
  deploy-clinica.sh status
USAGE
}

load_release() {
  [ -r "$OPS_DIR/.release.env" ] || { echo "Execute preparar e configure .release.env." >&2; exit 1; }
  set -a
  # shellcheck source=/dev/null
  . "$OPS_DIR/.release.env"
  set +a
}

require_clinic_key() {
  if ! grep -Eq '^[[:space:]]*CLINIC_DATA_KEY[[:space:]]*=[[:space:]]*[^[:space:]#]' "$1"; then
    echo "CLINIC_DATA_KEY ausente. Use preparar para uma instalação nova ou recupere a chave do cofre." >&2
    exit 1
  fi
}

action=${1:-}
[ "$#" -eq 0 ] || shift
case "$action" in
  preparar)
    [ "$#" -le 1 ] || { usage >&2; exit 2; }
    destination=${1:-/srv/healthly-api/ops}
    "$SCRIPT_DIR/bootstrap-vps.sh" install "$destination"
    umask 077
    (
      flock -x 9
      config="$destination/.env.production"
      if ! grep -Eq '^[[:space:]]*CLINIC_DATA_KEY[[:space:]]*=' "$config"; then
        # An existing installation may depend on a key injected outside this file.
        if [ -e "$destination/.release-state/current-image" ]; then
          echo "Instalação existente. Confirme a chave do portal no cofre antes de editar .env.production." >&2
          exit 1
        fi
        key=$(od -An -v -N32 -tx1 /dev/urandom | tr -d '[:space:]')
        [[ "$key" =~ ^[0-9a-f]{64}$ ]]
        pending=$(mktemp "$destination/.clinic-env.XXXXXXXX")
        trap 'rm -f -- "$pending"' EXIT
        cat "$config" > "$pending"
        printf '\nCLINIC_DATA_KEY=%s\n' "$key" >> "$pending"
        # Refuse to replace an operator-managed configuration symlink.
        [ ! -L "$config" ] || { echo "Defina CLINIC_DATA_KEY na origem de .env.production." >&2; exit 1; }
        mv -fT -- "$pending" "$config"
      fi
      require_clinic_key "$config"
    ) 9>"$destination/.prepare-clinic.lock"
    printf 'Chave do portal configurada em .env.production. Guarde uma cópia no cofre.\n'
    ;;
  conferir|publicar)
    first=0
    if [ "$action" = publicar ] && [ "${1:-}" = --primeiro-deploy ]; then first=1; shift; fi
    [ "$#" -eq 1 ] || { usage >&2; exit 2; }
    require_digest "$1"
    require_clinic_key "$OPS_DIR/.env.production"
    SMOKE_CLINIC=1 "$SCRIPT_DIR/deploy-from-ci.sh" --dry-run "$1"
    if [ "$action" = publicar ]; then
      FIRST_DEPLOY_EMPTY_DATABASE=$first SMOKE_CLINIC=1 exec "$SCRIPT_DIR/deploy-from-ci.sh" "$1"
    fi
    ;;
  criar-clinica)
    [ "$#" -eq 3 ] || { usage >&2; exit 2; }
    load_release
    ENV_FILE=${ENV_FILE:-$OPS_DIR/.env.production}
    COMPOSE_FILE=${COMPOSE_FILE:-$OPS_DIR/compose.vps.yaml}
    require_clinic_key "$ENV_FILE"
    state_dir=${RELEASE_STATE_DIR:-$OPS_DIR/.release-state}
    [ -r "$state_dir/current-image" ] || { echo "Publique a API antes de criar uma clínica." >&2; exit 1; }
    exec 9>"$state_dir/deploy.lock"
    flock -n 9 || { echo "Outra operação de release em andamento." >&2; exit 1; }
    HEALTHLY_API_IMAGE=$(cat "$state_dir/current-image")
    require_digest "$HEALTHLY_API_IMAGE"
    export HEALTHLY_API_IMAGE HEALTHLY_ENV_FILE="$ENV_FILE"
    if [ -n "${MIGRATION_DATABASE_URL:-}" ]; then
      DATABASE_URL=$MIGRATION_DATABASE_URL compose run --rm -T --no-deps -e DATABASE_URL api \
        node dist/provision-shared-clinic.js "$@"
    else
      compose run --rm -T --no-deps api node dist/provision-shared-clinic.js "$@"
    fi
    ;;
  seguranca)
    [ "$#" -eq 0 ] || { usage >&2; exit 2; }
    exec node "$SCRIPT_DIR/security-check.mjs" "$OPS_DIR"
    ;;
  versoes)
    [ "$#" -eq 0 ] || { usage >&2; exit 2; }
    load_release
    for label in current-image previous-image; do
      path="${RELEASE_STATE_DIR:-$OPS_DIR/.release-state}/$label"
      if [[ ! -f $path ]]; then
        printf '%s — sem registro\n' "$label"
        continue
      fi
      image=$(cat -- "$path")
      require_digest "$image"
      printf '%s — %s\n' "$label" "$image"
    done
    ;;
  status)
    [ "$#" -eq 0 ] || { usage >&2; exit 2; }
    load_release
    : "${SMOKE_BASE_URL:?configure a URL HTTPS do portal}"
    SMOKE_CLINIC=1 smoke "$SMOKE_BASE_URL"
    printf 'API e portal disponíveis em %s/clinic/\n' "${SMOKE_BASE_URL%/}"
    ;;
  -h|--help) usage ;;
  *) usage >&2; exit 2 ;;
esac
