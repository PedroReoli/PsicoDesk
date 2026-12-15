#!/usr/bin/env bash
set -euo pipefail
TEST_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
cd "$TEST_DIR/../../../.."
. apps/api/ops/scripts/psql-session.bash

# Every command targets a new cluster listening only on a private Unix socket.
# Override the server binary directory when the client tools come from another package.
server_bin=${POSTGRES_SERVER_BIN:-$(pg_config --bindir)}
umask 077
fixture=$(mktemp -d /tmp/healthly-pg.XXXXXXXX)
mkdir "$fixture/socket"

cleanup() {
  close_psql_session
  "$server_bin/pg_ctl" -D "$fixture/pgdata" -m fast -w stop >/dev/null 2>&1 || :
  rm -rf -- "$fixture"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

export PGHOST=$fixture/socket PGPORT=5432 PGUSER=healthly PGDATABASE=postgres
unset PGSERVICE PGOPTIONS PGHOSTADDR
url_for() {
  node --input-type=module -e '
    const [user, database] = process.argv.slice(1);
    const url = new URL("postgresql://localhost");
    url.username = user;
    url.pathname = database;
    url.searchParams.set("host", process.env.PGHOST);
    url.searchParams.set("port", process.env.PGPORT);
    console.log(url.href);
  ' "$1" "$2"
}
DATABASE_URL=$(url_for "$PGUSER" "$PGDATABASE")
export DATABASE_URL

"$server_bin/initdb" -D "$fixture/pgdata" -U "$PGUSER" --auth=trust --no-locale > "$fixture/init.log"
"$server_bin/pg_ctl" -D "$fixture/pgdata" -l "$fixture/pg.log" \
  -o "-c listen_addresses='' -k $fixture/socket -p $PGPORT" -w start
node apps/api/dist/migrate.js
createdb --maintenance-db="$DATABASE_URL" wrong_target
wrong_database=$(url_for "$PGUSER" wrong_target)
nonce=af6d7b4e103bc4d2
open_psql_session psql -XqAt -v ON_ERROR_STOP=1 -v "backup_lock=$nonce" "$DATABASE_URL"
cat >&"$psql_input" <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT pg_export_snapshot() FROM pg_advisory_lock(('x' || :'backup_lock')::bit(64)::bigint);
SQL
read -r -t 15 -u "$psql_output" snapshot
node apps/api/dist/deploy-migrate.js "--verify-backup-lock=$nonce"
if DATABASE_URL=$wrong_database node apps/api/dist/deploy-migrate.js "--require-backup-lock=$nonce" > "$fixture/wrong.log" 2>&1; then exit 1; fi
grep -q 'banco de backup não corresponde' "$fixture/wrong.log"
test "$(psql -XAt "$wrong_database" -c "SELECT to_regclass('schema_migrations') IS NULL")" = t
if pg_dump --snapshot="$snapshot" -Fc "$wrong_database" > "$fixture/wrong.dump" 2> "$fixture/wrong-dump.log"; then exit 1; fi
pg_dump --snapshot="$snapshot" -Fc "$DATABASE_URL" > "$fixture/snapshot.dump"
pg_restore --list "$fixture/snapshot.dump" >/dev/null
printf 'COMMIT;\n' >&"$psql_input"
node apps/api/dist/deploy-migrate.js "--require-backup-lock=$nonce"
close_psql_session
if node apps/api/dist/deploy-migrate.js "--require-backup-lock=$nonce" > "$fixture/lost.log" 2>&1; then exit 1; fi
echo 'Banco correto, banco divergente, snapshot no dump e perda da sessão validados.'

psql -Xq -v ON_ERROR_STOP=1 "$DATABASE_URL" <<'SQL'
CREATE ROLE psico_runtime LOGIN;
CREATE ROLE psico_archive LOGIN;
INSERT INTO clinics(id,name) VALUES ('bdb3bfb9-2c47-4ded-89e0-01ab053e5c0d','fixture');
INSERT INTO audit_events(clinic_id,action,resource_type,result,created_at) VALUES
 ('bdb3bfb9-2c47-4ded-89e0-01ab053e5c0d','fixture_old','device','success',now()-interval '9 days'),
 ('bdb3bfb9-2c47-4ded-89e0-01ab053e5c0d','fixture_recent','device','success',now());
SQL
psql -Xq -v ON_ERROR_STOP=1 "$DATABASE_URL" -v runtime_role=psico_runtime -v archive_role=psico_archive -f apps/api/ops/audit-roles.sql >/dev/null
runtime_url=$(url_for psico_runtime postgres)
archive_url=$(url_for psico_archive postgres)
psql -Xq -v ON_ERROR_STOP=1 "$runtime_url" -c "INSERT INTO audit_events(clinic_id,action,resource_type,result) VALUES ('bdb3bfb9-2c47-4ded-89e0-01ab053e5c0d','fixture_runtime','device','success')"
if psql -Xq -v ON_ERROR_STOP=1 "$runtime_url" -c "DELETE FROM audit_events" > "$fixture/runtime.log" 2>&1; then exit 1; fi
if psql -Xq -v ON_ERROR_STOP=1 "$archive_url" -c "UPDATE audit_events SET action='nope'" > "$fixture/archive.log" 2>&1; then exit 1; fi

cat > "$fixture/pg_service.conf" <<CONF
[archive]
host=$PGHOST
port=$PGPORT
dbname=postgres
user=psico_archive
CONF
cat > "$fixture/rclone.conf" <<'CONF'
[vault]
type = local
CONF
age-keygen -o "$fixture/key.age" 2> "$fixture/age.log"
recipient=$(age-keygen -y "$fixture/key.age")
export PGSERVICEFILE="$fixture/pg_service.conf" AUDIT_PGSERVICE=archive RCLONE_CONFIG="$fixture/rclone.conf"
export AUDIT_RETENTION_DAYS=7 BACKUP_AGE_RECIPIENT="$recipient"
if AUDIT_ARCHIVE_REMOTE=missing:fixture apps/api/ops/scripts/archive-audit.sh > "$fixture/offsite-failed.log" 2>&1; then exit 1; fi
test "$(psql -XAt "$DATABASE_URL" -c "SELECT count(*) FROM audit_events WHERE action='fixture_old'")" = 1
AUDIT_ARCHIVE_REMOTE="vault:$fixture/vault" apps/api/ops/scripts/archive-audit.sh
test "$(psql -XAt "$DATABASE_URL" -c 'SELECT string_agg(action, chr(44) ORDER BY action) FROM audit_events')" = fixture_recent,fixture_runtime
archive=$(find "$fixture/vault" -type f -name '*.jsonl.age')
expected=$(cat "$archive.sha256")
actual=$(sha256sum < "$archive")
test "$expected" = "${actual%% *}"
AUDIT_ARCHIVE_REMOTE="vault:$fixture/vault" apps/api/ops/scripts/verify-audit-archive.sh
legacy="${archive/healthly-audit-/psicodesk-audit-}"
cp "$archive" "$legacy"
cp "$archive.sha256" "$legacy.sha256"
AUDIT_ARCHIVE_REMOTE="vault:$fixture/vault" apps/api/ops/scripts/verify-audit-archive.sh "${legacy##*/}"
age -d -i "$fixture/key.age" -o "$fixture/readback.jsonl" "$archive"
grep -q fixture_old "$fixture/readback.jsonl"
printf '\ncorrompido\n' >> "$archive"
if AUDIT_ARCHIVE_REMOTE="vault:$fixture/vault" apps/api/ops/scripts/verify-audit-archive.sh > "$fixture/checksum.log" 2>&1; then
  exit 1
fi
grep -q 'checksum da auditoria divergente' "$fixture/checksum.log"
echo 'Papéis separados, cópia cifrada e retenção após confirmação validados.'

CLINIC_RUNTIME_ROLE=psico_runtime node apps/api/dist/migrate.js
test "$(psql -XAt "$runtime_url" -c "SELECT has_table_privilege(current_user,'clinic_care_summary','SELECT') AND has_table_privilege(current_user,'clinic_care_summary','INSERT') AND NOT has_table_privilege(current_user,'clinic_care_summary','UPDATE,DELETE,TRUNCATE') AND has_table_privilege(current_user,'clinic_group_amendments','SELECT') AND has_table_privilege(current_user,'clinic_group_amendments','INSERT') AND NOT has_table_privilege(current_user,'clinic_group_amendments','UPDATE,DELETE,TRUNCATE') AND has_table_privilege(current_user,'clinic_group_sessions','SELECT') AND has_table_privilege(current_user,'clinic_group_sessions','INSERT') AND NOT has_table_privilege(current_user,'clinic_group_sessions','UPDATE,DELETE,TRUNCATE') AND has_table_privilege(current_user,'clinic_consents','SELECT') AND has_table_privilege(current_user,'clinic_consents','INSERT') AND NOT has_table_privilege(current_user,'clinic_consents','UPDATE,DELETE,TRUNCATE') AND has_table_privilege(current_user,'clinic_observations','SELECT') AND has_table_privilege(current_user,'clinic_observations','INSERT') AND NOT has_table_privilege(current_user,'clinic_observations','UPDATE,DELETE,TRUNCATE') AND has_table_privilege(current_user,'clinic_follow_ups','SELECT') AND has_table_privilege(current_user,'clinic_follow_ups','INSERT') AND NOT has_table_privilege(current_user,'clinic_follow_ups','UPDATE,DELETE,TRUNCATE') AND has_table_privilege(current_user, 'clinic_care_reports', 'SELECT') AND has_table_privilege(current_user, 'clinic_care_reports', 'INSERT') AND NOT has_table_privilege(current_user, 'clinic_care_reports', 'UPDATE,DELETE,TRUNCATE') AND has_table_privilege(current_user, 'clinic_restricted_notes', 'SELECT') AND has_table_privilege(current_user, 'clinic_restricted_notes', 'INSERT') AND NOT has_table_privilege(current_user, 'clinic_restricted_notes', 'UPDATE,DELETE,TRUNCATE') AND has_table_privilege(current_user, 'clinic_entries', 'INSERT,UPDATE') AND has_table_privilege(current_user, 'clinic_sessions', 'DELETE') AND NOT has_table_privilege(current_user, 'clinic_entries', 'DELETE')")" = t
test "$(psql -XAt "$runtime_url" -c "SELECT has_column_privilege(current_user,'clinic_sessions','last_activity_at','UPDATE') AND NOT has_column_privilege(current_user,'clinic_sessions','expires_at','UPDATE')")" = t
test "$(psql -XAt "$runtime_url" -c "SELECT has_table_privilege(current_user,'clinic_research','SELECT') AND has_table_privilege(current_user,'clinic_research','INSERT') AND NOT has_table_privilege(current_user,'clinic_research','UPDATE,DELETE,TRUNCATE')")" = t
CLINIC_TEST_DATABASE_URL="$DATABASE_URL" npm run test --workspace @healthly/api -- src/clinic/clinic.test.ts
