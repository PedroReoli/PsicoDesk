#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
OPS_DIR=$(CDPATH='' cd -- "$SCRIPT_DIR/.." && pwd)
config=$OPS_DIR/.release.env
[ -r "$config" ] || { echo "configuração operacional ausente: $config" >&2; exit 1; }

# The administrator owns this shell config. Use .env.production for Compose only.
set -a
# shellcheck source=/dev/null
. "$config"
set +a
if [ -n "${SSH_ORIGINAL_COMMAND:-}" ]; then
  : "${DEPLOY_IMAGE_REPOSITORY:?configure o repositório GHCR permitido}"
  prefix="$SCRIPT_DIR/deploy-from-ci.sh $DEPLOY_IMAGE_REPOSITORY@sha256:"
  case "$SSH_ORIGINAL_COMMAND" in
    "$prefix"*) set -- "$DEPLOY_IMAGE_REPOSITORY@sha256:${SSH_ORIGINAL_COMMAND#"$prefix"}" ;;
    *) echo "comando SSH fora do escopo de deploy" >&2; exit 2 ;;
  esac
fi
exec "$SCRIPT_DIR/deploy.sh" "$@"
