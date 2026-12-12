#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
API_DIR=$(CDPATH='' cd -- "$SCRIPT_DIR/../.." && pwd)
. "$SCRIPT_DIR/ops-common.sh"
ENV_FILE=${ENV_FILE:-$API_DIR/.env.compose}
COMPOSE_FILE=${COMPOSE_FILE:-$API_DIR/compose.dev.yaml}

command -v docker >/dev/null 2>&1 || { echo "docker não encontrado" >&2; exit 1; }
[ -f "$ENV_FILE" ] || { echo "crie $ENV_FILE a partir de .env.compose.example" >&2; exit 1; }

compose config --quiet
compose up -d --wait postgres minio
compose run --rm minio-init
compose run --rm --build migrate
compose up -d --no-deps --build --wait api

compose port api 8787
