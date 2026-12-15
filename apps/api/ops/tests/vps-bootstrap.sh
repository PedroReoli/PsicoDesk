#!/usr/bin/env bash
set -euo pipefail
ops=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
umask 077
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT

destination=$fixture/ops
"$ops/scripts/bootstrap-vps.sh" install "$destination"
printf '%s\n' '# fixture preservado' >> "$destination/.release.env"
"$ops/scripts/bootstrap-vps.sh" install "$destination"
grep -q 'fixture preservado' "$destination/.release.env"
test "$(stat -c %a "$destination/.env.production")" = 600
clinic="$destination/scripts/deploy-clinica.sh"
"$clinic" preparar "$destination"
grep -Eq '^CLINIC_DATA_KEY=[0-9a-f]{64}$' "$destination/.env.production"
cp "$destination/.env.production" "$fixture/clinic.env"
"$clinic" preparar "$destination"
cmp -s "$fixture/clinic.env" "$destination/.env.production"
test "$(stat -c %a "$destination/.env.production")" = 600

mkdir "$fixture/bin"
for tool in docker curl psql pg_dump pg_restore age rclone; do
  printf '#!/bin/sh\nexit 0\n' > "$fixture/bin/$tool"
done
chmod +x "$fixture"/bin/*
export PATH="$fixture/bin:$PATH"
if "$destination/scripts/bootstrap-vps.sh" check "$destination"; then exit 1; fi
# O fixture cobre o preflight sem acesso a serviços ou credenciais reais.
sed -n '/^CLINIC_DATA_KEY=/p' "$fixture/clinic.env" > "$destination/.env.production"
printf '%s\n' 'API_DOMAIN=sync.fixture.test' >> "$destination/.env.production"
printf '%s\n' 'SMOKE_BASE_URL=https://sync.fixture.test' > "$destination/.release.env"
"$destination/scripts/bootstrap-vps.sh" check "$destination"
chmod 644 "$destination/.release.env"
if "$destination/scripts/bootstrap-vps.sh" check "$destination"; then exit 1; fi
chmod 600 "$destination/.release.env"

cat > "$destination/.release.env" <<'ENV'
DEPLOY_IMAGE_REPOSITORY=ghcr.io/example/healthly-api
ENV
cat > "$destination/scripts/deploy.sh" <<'SH'
#!/bin/sh
printf '%s\n' "$@" > "$TEST_CALL"
printf '%s\n' "${FIRST_DEPLOY_EMPTY_DATABASE:-0}" "${SMOKE_CLINIC:-0}" > "$TEST_CALL.flags"

SH
export TEST_CALL=$fixture/call
digest=ghcr.io/example/healthly-api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
SSH_ORIGINAL_COMMAND="$destination/scripts/deploy-from-ci.sh --dry-run $digest" \
  "$destination/scripts/deploy-from-ci.sh"
test "$(cat "$TEST_CALL")" = "$(printf '%s\n' --dry-run "$digest")"
if SSH_ORIGINAL_COMMAND="$destination/scripts/deploy-from-ci.sh --dry-run ghcr.io/other/api@sha256:abc" \
  "$destination/scripts/deploy-from-ci.sh"; then exit 1; fi

"$clinic" conferir "$digest"
test "$(cat "$TEST_CALL")" = "$(printf '%s\n' --dry-run "$digest")"
"$clinic" publicar --primeiro-deploy "$digest"
test "$(cat "$TEST_CALL")" = "$digest"
test "$(cat "$TEST_CALL.flags")" = "$(printf '%s\n' 1 1)"
"$clinic" publicar "$digest"
test "$(cat "$TEST_CALL.flags")" = "$(printf '%s\n' 0 1)"
if "$clinic" criar-clinica "Clínica fixture" "Titular" titular; then exit 1; fi

export OPS_ALERT_WEBHOOK_FILE=$fixture/webhook
printf '%s\n' 'https://alerts.example.test/webhook' > "$OPS_ALERT_WEBHOOK_FILE"
cat > "$fixture/bin/curl" <<'SH'
#!/bin/sh
read -r config
[ "$config" = 'url = "https://alerts.example.test/webhook"' ] || exit 1
printf '%s' "${TEST_HTTP_STATUS:-204}"
SH
"$destination/scripts/notify-ops.sh" rehearsal
if TEST_HTTP_STATUS=302 "$destination/scripts/notify-ops.sh" rehearsal; then exit 1; fi

export BACKUP_BUCKET_REMOTE=cofre:objects
cat > "$destination/scripts/verify-restore.sh" <<'SH'
#!/bin/sh
test -f "$1.sha256"
SH
cat > "$fixture/bin/rclone" <<'SH'
#!/bin/sh
case "$1" in
  cat) printf '%s\n' "${TEST_MARKER:-verified}" ;;
  copy) mkdir -- "$3"; printf 'fixture' > "$3/object" ;;
  check) [ "$2" = '--download' ] && [ -f "$4/object" ] ;;
  *) exit 2 ;;
esac
SH
touch "$fixture/backup.dump.age" "$fixture/backup.dump.age.sha256"
"$destination/scripts/verify-recovery.sh" "$fixture/backup.dump.age" 20261212T120000Z-fixture
if TEST_MARKER=invalid "$destination/scripts/verify-recovery.sh" "$fixture/backup.dump.age" 20261212T120000Z-fixture; then exit 1; fi
echo 'Bootstrap repetível, permissões, SSH restrito, ensaio de recuperação e alerta validados.'

# Exercise the same installed dispatcher as npm run ops, without a network or real secrets.
root=$(cd "$ops/../../.." && pwd)
export HEALTHLY_OPS_DIR="$destination"
mkdir -p "$destination/.release-state"
printf '%s\n' "$digest" > "$destination/.release-state/current-image"
node "$root/scripts/ops.mjs" vps-versions > "$fixture/versions"
grep -q 'current-image' "$fixture/versions"
grep -q 'previous-image' "$fixture/versions"
node "$root/scripts/ops.mjs" vps-check "$digest"
test "$(cat "$TEST_CALL")" = "$(printf '%s\n' --dry-run "$digest")"
node "$root/scripts/ops.mjs" vps-deploy "$digest"
test "$(cat "$TEST_CALL.flags")" = "$(printf '%s\n' 0 1)"
if node "$root/scripts/ops.mjs" vps-deploy --primeiro-deploy "$digest"; then exit 1; fi
cat >> "$destination/.env.production" <<'ENV'
ACME_EMAIL=ops@fixture.test
DATABASE_URL=postgresql://user:hidden@fixture.test/db
JWT_SECRET=fixture-only-private-value-00000000001
DEVICE_SECRET_PEPPER=fixture-only-private-value-00000000002
S3_REGION=test
S3_BUCKET=test
S3_ACCESS_KEY_ID=fixture-only-access
S3_SECRET_ACCESS_KEY=fixture-only-storage
ENV
cat >> "$destination/.release.env" <<'ENV'
SMOKE_BASE_URL=https://sync.fixture.test
PGSERVICE=test
PGSERVICEFILE=/tmp/service
PGPASSFILE=/tmp/pass
BACKUP_DIR=/tmp/backups
BACKUP_AGE_RECIPIENT=age1test
BACKUP_REMOTE=test:backup
RCLONE_CONFIG=/tmp/rclone
ENV
node "$root/scripts/ops.mjs" vps-security > "$fixture/result" 2>&1
chmod 644 "$destination/.env.production"
if node "$root/scripts/ops.mjs" vps-security >> "$fixture/result" 2>&1; then exit 1; fi
chmod 600 "$destination/.env.production"
printf 'JWT_SECRET=fixture-only-private-value-00000000002\n' >> "$destination/.env.production"
printf 'UNUSED=$(touch %s)\n' "$fixture/unsafe" >> "$destination/.release.env"
if node "$root/scripts/ops.mjs" vps-security >> "$fixture/result" 2>&1; then exit 1; fi
test ! -e "$fixture/unsafe"
grep -q 'reutilização' "$fixture/result"
grep -q 'duplicada' "$fixture/result"
! grep -q 'fixture-only' "$fixture/result" || exit 1
echo 'Menu de VPS e verificação local validados.'
