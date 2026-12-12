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
  prefix="$SCRIPT_DIR/deploy-from-ci.sh"
  repository="$DEPLOY_IMAGE_REPOSITORY@sha256:"
  case "$SSH_ORIGINAL_COMMAND" in
    "$prefix --dry-run $repository"*)
      set -- --dry-run "$repository${SSH_ORIGINAL_COMMAND#"$prefix --dry-run $repository"}" ;;
    "$prefix $repository"*)
      set -- "$repository${SSH_ORIGINAL_COMMAND#"$prefix $repository"}" ;;
    *) echo "comando SSH fora do escopo de deploy" >&2; exit 2 ;;
  esac
fi
if [ "${1:-}" = --dry-run ]; then
  "$SCRIPT_DIR/bootstrap-vps.sh" check "$OPS_DIR"
fi
exec "$SCRIPT_DIR/deploy.sh" "$@"
