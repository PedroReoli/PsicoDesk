#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
API_DIR=$(CDPATH='' cd -- "$SCRIPT_DIR/../.." && pwd)
cd "$API_DIR/../.."
umask 077
fixture=$(mktemp -d)
COMPOSE_PROJECT_NAME=healthly-check-$(basename "$fixture" | tr '[:upper:].' '[:lower:]-')
COMPOSE_FILE=$API_DIR/compose.dev.yaml
COMPOSE_OVERRIDE_FILE=$fixture/override.yaml
ENV_FILE=$fixture/env
export COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_OVERRIDE_FILE ENV_FILE
. "$SCRIPT_DIR/ops-common.sh"
. "$SCRIPT_DIR/psql-session.bash"
# These credentials belong to the isolated, short-lived CI fixture.
cat > "$ENV_FILE" <<'ENV'
POSTGRES_DB=healthly
POSTGRES_USER=healthly
POSTGRES_PASSWORD=fixture-pg-password
MINIO_ROOT_USER=healthly
MINIO_ROOT_PASSWORD=fixture-s3-password
MINIO_KMS_SECRET_KEY=fixture:Mjg1NjJkNzUzYzkxNTEyOTAwNzgyNTYwYTlmN2NiNDc=
S3_BUCKET=healthly-fixture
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
services:
  api:
    environment:
      CLINIC_DATA_KEY: '9191919191919191919191919191919191919191919191919191919191919191'
volumes:
  postgres-data:
    name: ${COMPOSE_PROJECT_NAME}-postgres
  minio-data:
    name: ${COMPOSE_PROJECT_NAME}-minio
YAML
cleanup() {
  close_psql_session
  compose down -v >/dev/null 2>&1 || :
  rm -rf -- "$fixture"
}

trap cleanup EXIT
trap 'exit 1' HUP INT TERM

compose up --build -d --wait --wait-timeout 180 api
port=$(compose port api 8787)
curl --fail --silent "http://$port/ready"
curl --fail --silent "http://$port/clinic/" | grep -q 'Healthly Clínica'
curl --fail --silent --output /dev/null "http://$port/clinic/app.js"
curl --fail --silent --output /dev/null "http://$port/clinic/care.js"
curl --fail --silent --output /dev/null "http://$port/clinic/odontogram.js"
curl --fail --silent --output /dev/null "http://$port/clinic/odontogram.css"
curl --fail --silent --output /dev/null "http://$port/clinic/attendance.js"
curl --fail --silent --output /dev/null "http://$port/clinic/attendance.css"
curl --fail --silent --output /dev/null "http://$port/clinic/summary.js"
curl --fail --silent --output /dev/null "http://$port/clinic/consents.js"
curl --fail --silent --output /dev/null "http://$port/clinic/groups.js"
curl --fail --silent --output /dev/null "http://$port/clinic/observations.js"
curl --fail --silent --output /dev/null "http://$port/clinic/follow-ups.js"
curl --fail --silent --output /dev/null "http://$port/clinic/follow-ups.css"
curl --fail --silent --output /dev/null "http://$port/clinic/reports.js"
curl --fail --silent --output /dev/null "http://$port/clinic/reports.css"
curl --fail --silent --output /dev/null "http://$port/clinic/styles.css"
compose exec -T api node --input-type=module < "$SCRIPT_DIR/check-sync.mjs"

# The same candidate image verifies an actual source session and rejects a different database.
compose exec -T postgres createdb -U healthly healthly_wrong_database
backup_lock=af6d7b4e103bc4d2
open_psql_session docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" \
  -f "$COMPOSE_OVERRIDE_FILE" exec -T postgres psql -XqAt -v ON_ERROR_STOP=1 \
  -v "backup_lock=$backup_lock" -U healthly -d healthly
cat >&"$psql_input" <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT pg_export_snapshot() FROM pg_advisory_lock(('x' || :'backup_lock')::bit(64)::bigint);
SQL
read -r -t 15 -u "$psql_output" snapshot
compose exec -T api node dist/deploy-migrate.js "--verify-backup-lock=$backup_lock"
wrong_database=postgresql://healthly:fixture-pg-password@postgres:5432/healthly_wrong_database
if compose exec -T -e DATABASE_URL="$wrong_database" api \
  node dist/deploy-migrate.js "--require-backup-lock=$backup_lock"; then
  echo "o migrador aceitou um banco diferente do backup" >&2
  exit 1
fi
compose exec -T postgres pg_dump -Fc --snapshot="$snapshot" -U healthly healthly >/dev/null
printf 'COMMIT;\n' >&"$psql_input"
compose exec -T api node dist/deploy-migrate.js "--require-backup-lock=$backup_lock"
close_psql_session

BACKUP_EXPECT_CLINIC_ID=7ea01275-97f4-4220-a5ca-482db13def06 VERIFY_BACKUP=1 BACKUP_DIR="$fixture" BACKUP_MODE=compose \
  "$SCRIPT_DIR/backup-postgres.sh"
if [ "$#" -eq 1 ]; then
  container=$(compose ps -q api)
  docker tag "$(docker inspect --format '{{.Image}}' "$container")" "$1"
fi
