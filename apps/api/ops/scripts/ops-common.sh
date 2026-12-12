#!/bin/sh

compose() {
  if [ -n "${COMPOSE_OVERRIDE_FILE:-}" ]; then
    set -- -f "$COMPOSE_OVERRIDE_FILE" "$@"
  fi
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

require_digest() {
  if ! printf '%s\n' "$1" | grep -Eq '^[^[:space:]@]+@sha256:[a-f0-9]{64}$'; then
    echo "informe uma imagem por digest sha256 completo" >&2
    exit 2
  fi
}

smoke() {
  case "$1" in
    https://*) ;;
    *) echo "informe uma URL HTTPS para o smoke test" >&2; return 2 ;;
  esac
  status=$(curl --proto '=https' --fail --silent --show-error --max-time 10 \
    --retry 6 --retry-all-errors --output /dev/null --write-out '%{http_code}' "${1%/}/ready") || return
  [ "$status" = 200 ] || return 1
  if [ "${SMOKE_CLINIC:-0}" = 1 ]; then
    status=$(curl --proto '=https' --fail --silent --show-error --max-time 10 \
      --retry 3 --retry-all-errors --output /dev/null --write-out '%{http_code}' "${1%/}/clinic/") || return
    [ "$status" = 200 ] || return 1
  fi
  if [ -n "${SMOKE_DEVICE_FILE:-}" ]; then
    node "$SCRIPT_DIR/smoke-device.mjs" "$1" "$SMOKE_DEVICE_FILE"
  fi
}

record_image() {
  pending=$(mktemp "$1/.image.XXXXXXXX") || return
  if ! printf '%s\n' "$3" > "$pending" || ! mv -f -- "$pending" "$1/$2"; then
    rm -f -- "$pending"
    return 1
  fi
}
