#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
API_DIR=$(CDPATH='' cd -- "$SCRIPT_DIR/../.." && pwd)
cd "$API_DIR/../.."
umask 077
fixture=$(mktemp -d)
COMPOSE_PROJECT_NAME=psicodesk-check-$(basename "$fixture" | tr '[:upper:].' '[:lower:]-')
COMPOSE_FILE=$API_DIR/compose.dev.yaml
COMPOSE_OVERRIDE_FILE=$fixture/override.yaml
ENV_FILE=$fixture/env
export COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_OVERRIDE_FILE ENV_FILE
. "$SCRIPT_DIR/ops-common.sh"
# These credentials belong to the isolated, short-lived CI fixture.
cat > "$ENV_FILE" <<'ENV'
POSTGRES_DB=psicodesk
POSTGRES_USER=psicodesk
POSTGRES_PASSWORD=fixture-pg-password
MINIO_ROOT_USER=psicodesk
MINIO_ROOT_PASSWORD=fixture-s3-password
MINIO_KMS_SECRET_KEY=fixture:Mjg1NjJkNzUzYzkxNTEyOTAwNzgyNTYwYTlmN2NiNDc=
S3_BUCKET=psicodesk-fixture
S3_PRESIGN_ENDPOINT=http://minio:9000
JWT_SECRET=fixture-jwt-secret-not-for-production
DEVICE_SECRET_PEPPER=fixture-pepper-not-for-production
POSTGRES_PORT=0
MINIO_API_PORT=0
MINIO_CONSOLE_PORT=0
API_PORT=0
ENV
# Override the fixed dev volume names so this test cannot touch local data.
cat > "$fixture/override.yaml" <<'YAML'
volumes:
  postgres-data:
    name: ${COMPOSE_PROJECT_NAME}-postgres
  minio-data:
    name: ${COMPOSE_PROJECT_NAME}-minio
YAML
cleanup() {
  compose down -v >/dev/null 2>&1 || :
  rm -rf -- "$fixture"
}

trap cleanup EXIT
trap 'exit 1' HUP INT TERM

compose up --build -d --wait --wait-timeout 180 api
port=$(compose port api 8787)
curl --fail --silent "http://$port/ready"
compose exec -T api node --input-type=module < "$SCRIPT_DIR/check-sync.mjs"
BACKUP_EXPECT_CLINIC_ID=7ea01275-97f4-4220-a5ca-482db13def06 VERIFY_BACKUP=1 BACKUP_DIR="$fixture" BACKUP_MODE=compose \
  "$SCRIPT_DIR/backup-postgres.sh"
if [ "$#" -eq 1 ]; then
  container=$(compose ps -q api)
  docker tag "$(docker inspect --format '{{.Image}}' "$container")" "$1"
fi
