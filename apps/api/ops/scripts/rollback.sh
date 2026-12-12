#!/bin/sh
set -eu

# Rollback para imagem anterior registrada.
# Uso: rollback.sh [imagem@sha256:digest]
# Se nenhum digest for passado, usa a última imagem registrada em .release-state/.

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
OPS_DIR=$(CDPATH='' cd -- "$SCRIPT_DIR/.." && pwd)
. "$SCRIPT_DIR/ops-common.sh"

# Lock file impede operações concorrentes de release.
state_dir=${RELEASE_STATE_DIR:-$OPS_DIR/.release-state}
umask 077
mkdir -p -- "$state_dir"
exec 9>"$state_dir/deploy.lock"
flock -n 9 || { echo "outra operação de release em andamento" >&2; exit 1; }

[ "$#" -le 1 ] || { echo "uso: $0 [imagem@sha256:digest]" >&2; exit 2; }
# Sem argumento: usa a imagem anterior salva pelo deploy.sh.
target=${1:-$(cat "$state_dir/previous-image")}
require_digest "$target"
: "${SMOKE_BASE_URL:?informe a URL pública HTTPS da API}"
COMPOSE_FILE=${COMPOSE_FILE:-$OPS_DIR/compose.vps.yaml}
ENV_FILE=${ENV_FILE:-$OPS_DIR/.env.production}
export PSICODESK_API_IMAGE="$target" PSICODESK_ENV_FILE="$ENV_FILE"

compose config --quiet
compose pull api
# Publica apenas o container api (--no-deps evita recriar postgres/s3).
compose up -d --no-deps --wait --wait-timeout 120 api
smoke "$SMOKE_BASE_URL"
record_image "$state_dir" current-image "$target"
echo "imagem anterior restaurada com o schema atual: $target"
