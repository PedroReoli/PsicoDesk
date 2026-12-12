#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
OPS_DIR=$(CDPATH='' cd -- "$SCRIPT_DIR/.." && pwd)
. "$SCRIPT_DIR/ops-common.sh"

COMPOSE_FILE=${COMPOSE_FILE:-$OPS_DIR/compose.vps.yaml}
ENV_FILE=${ENV_FILE:-$OPS_DIR/.env.production}
export PSICODESK_ENV_FILE="$ENV_FILE"
window=${AUDIT_MONITOR_WINDOW:-15m}
count=$(compose logs --since "$window" --no-color --no-log-prefix api |
  awk '/"msg":"audit record failed"/ { count++ } END { print count+0 }')
if [ "$count" -gt 0 ]; then
  printf 'Falha na auditoria. %s registros operacionais nos últimos %s.\n' "$count" "$window" >&2
  exit 1
fi
