#!/usr/bin/env bash
set -euo pipefail

OPS_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
mkdir "$fixture/bin" "$fixture/scripts" "$fixture/state"
cp "$OPS_DIR/scripts/"{deploy.sh,ops-common.sh,psql-session.bash} "$fixture/scripts"
touch "$fixture/compose.yaml" "$fixture/release.env"
export COMPOSE_FILE="$fixture/compose.yaml" ENV_FILE="$fixture/release.env"
export RELEASE_STATE_DIR="$fixture/state" SMOKE_BASE_URL=https://fixture.invalid PGSERVICE=fixture
export PATH="$fixture/bin:$PATH"
export EVENTS="$fixture/events" ACTIVE_IMAGE="$fixture/active-image"
export OLD_IMAGE=ghcr.io/fixture/api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export TARGET_IMAGE=ghcr.io/fixture/api@sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb

cat > "$fixture/bin/psql" <<'MOCK'
#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *pg_advisory_lock*) printf '%s\n' 00000003-0000009A-1 ;;
  esac
done
MOCK
cat > "$fixture/bin/docker" <<'MOCK'
#!/bin/sh
set -eu
if [ "$1" = inspect ]; then
  printf '%s\n' "$OLD_IMAGE"
  exit 0
fi
shift 5
case "$1" in
  config|pull) ;;
  ps) printf '%s\n' fixture-api ;;
  run)
    case "$*" in *dist/deploy-migrate.js*) ;; *) exit 1 ;; esac
    case "$*" in
      *--verify-backup-lock=*)
        echo verified >> "$EVENTS"
        test "${WRONG_DATABASE:-0}" = 0 ;;
      *--require-backup-lock=*)
        test "${LOST_SESSION:-0}" = 0 || exit 1
        echo migrated >> "$EVENTS" ;;
      *) exit 1 ;;
    esac
    ;;
  up)
    printf '%s\n' "$PSICODESK_API_IMAGE" > "$ACTIVE_IMAGE"
    printf 'up %s\n' "$PSICODESK_API_IMAGE" >> "$EVENTS"
    ;;
  *) exit 1 ;;
esac
MOCK
cat > "$fixture/bin/curl" <<'MOCK'
#!/bin/sh
set -eu
for argument do url=$argument; done
if [ "${FAIL_READINESS:-0}" = 1 ] && [ "$(cat "$ACTIVE_IMAGE")" = "$TARGET_IMAGE" ]; then
  printf '%s' 503
elif [ "${FAIL_CLINIC:-0}" = 1 ] && [ "$url" = "$SMOKE_BASE_URL/clinic/" ]; then
  printf '%s' 404
else
  printf '%s' 200
fi
MOCK
cat > "$fixture/scripts/backup-offsite.sh" <<'MOCK'
#!/bin/sh
set -eu
test "$BACKUP_MODE" = external && test "$VERIFY_BACKUP" = 1
test "$BACKUP_SNAPSHOT" = 00000003-0000009A-1
echo backed-up >> "$EVENTS"
MOCK
chmod +x "$fixture/bin/"* "$fixture/scripts/backup-offsite.sh"
deploy="$fixture/scripts/deploy.sh"

if WRONG_DATABASE=1 "$deploy" "$TARGET_IMAGE"; then exit 1; fi
test "$(cat "$EVENTS")" = verified
test ! -e "$RELEASE_STATE_DIR/previous-image"
: > "$EVENTS"

if LOST_SESSION=1 "$deploy" "$TARGET_IMAGE"; then exit 1; fi
test "$(cat "$EVENTS")" = "$(printf '%s\n' verified backed-up)"
test ! -e "$ACTIVE_IMAGE"
: > "$EVENTS"

"$deploy" "$TARGET_IMAGE"
test "$(cat "$EVENTS")" = "$(printf '%s\n' verified backed-up migrated "up $TARGET_IMAGE")"
test "$(cat "$RELEASE_STATE_DIR/current-image")" = "$TARGET_IMAGE"
: > "$EVENTS"

if FAIL_READINESS=1 "$deploy" "$TARGET_IMAGE"; then exit 1; fi
test "$(cat "$EVENTS")" = "$(printf '%s\n' verified backed-up migrated "up $TARGET_IMAGE" "up $OLD_IMAGE")"
test "$(cat "$RELEASE_STATE_DIR/current-image")" = "$OLD_IMAGE"
if SMOKE_CLINIC=1 FAIL_CLINIC=1 "$deploy" "$TARGET_IMAGE"; then exit 1; fi
test "$(cat "$RELEASE_STATE_DIR/current-image")" = "$OLD_IMAGE"
echo 'Bloqueio antes da cópia, perda de sessão, publicação e rollback simulados.'
