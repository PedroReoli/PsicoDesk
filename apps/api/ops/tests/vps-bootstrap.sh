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
DEPLOY_IMAGE_REPOSITORY=ghcr.io/example/psicodesk-api
ENV
cat > "$destination/scripts/deploy.sh" <<'SH'
#!/bin/sh
printf '%s\n' "$@" > "$TEST_CALL"
printf '%s\n' "${FIRST_DEPLOY_EMPTY_DATABASE:-0}" "${SMOKE_CLINIC:-0}" > "$TEST_CALL.flags"

SH
export TEST_CALL=$fixture/call
digest=ghcr.io/example/psicodesk-api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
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
