#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
. "$SCRIPT_DIR/psql-session.bash"
: "${AUDIT_PGSERVICE:?configure a conexão libpq do papel de manutenção da trilha}"
: "${AUDIT_ARCHIVE_REMOTE:?configure um destino separado para os arquivos de auditoria}"
: "${BACKUP_AGE_RECIPIENT:?configure o destinatário age do cofre}"
: "${AUDIT_RETENTION_DAYS:?configure a janela de retenção no banco}"
archive_limit=${AUDIT_ARCHIVE_LIMIT:-5000}

[[ "$AUDIT_ARCHIVE_REMOTE" == *:* && "$AUDIT_RETENTION_DAYS" =~ ^[1-9][0-9]*$ &&
  "$archive_limit" =~ ^[1-9][0-9]*$ ]] || { echo "configuração de arquivo inválida" >&2; exit 2; }
[ "$AUDIT_RETENTION_DAYS" -ge 7 ] || { echo "preserve pelo menos a janela de sete dias do resumo" >&2; exit 2; }
umask 077
working_dir=$(mktemp -d)
cleanup() {
  close_psql_session
  rm -rf -- "$working_dir"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

# Keep the selection and eventual deletion on the same connection.
PGSERVICE=$AUDIT_PGSERVICE open_psql_session psql -XqAt -w -v ON_ERROR_STOP=1 \
  -v "days=$AUDIT_RETENTION_DAYS" -v "batch_limit=$archive_limit"
cat >&"$psql_input" <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT pg_try_advisory_xact_lock(8614208) AS locked \gset
\if :locked
CREATE TEMP TABLE audit_archive_selection ON COMMIT DROP AS
  SELECT id FROM audit_events
   WHERE created_at < now() - make_interval(days => :'days'::int)
   ORDER BY created_at, id LIMIT :'batch_limit'::int;
SELECT to_jsonb(event)::text
  FROM audit_events event JOIN audit_archive_selection selection USING (id)
 ORDER BY event.id;
\echo audit_export_complete
\else
\echo audit_archive_busy
\quit
\endif
SQL

count=0
{
  while IFS= read -r -t 60 -u "$psql_output" line; do
    case "$line" in
      audit_export_complete) break ;;
      '{'*) printf '%s\n' "$line"; count=$((count + 1)) ;;
      *) echo "não foi possível selecionar eventos de auditoria" >&2; exit 1 ;;
    esac
  done
  [ "${line:-}" = audit_export_complete ] || { echo "exportação incompleta" >&2; exit 1; }
} > "$working_dir/events.jsonl"

if [ "$count" -eq 0 ]; then
  echo "Nenhum evento elegível para arquivamento."
  exit 0
fi

name=psicodesk-audit-$(date -u +%Y%m%dT%H%M%SZ)-${working_dir##*.}.jsonl.age
age -r "$BACKUP_AGE_RECIPIENT" -o "$working_dir/$name" "$working_dir/events.jsonl"
digest=$(sha256sum < "$working_dir/$name")
printf '%s\n' "${digest%% *}" > "$working_dir/$name.sha256"
destination=${AUDIT_ARCHIVE_REMOTE%/}
rclone copyto --immutable "$working_dir/$name" "$destination/$name"
rclone check --one-way --download --include "/$name" "$working_dir" "$destination"
rclone copyto --immutable "$working_dir/$name.sha256" "$destination/$name.sha256"

# The only eligible rows are the ones exported and verified above.
printf '\\set expected_count %s\n' "$count" >&"$psql_input"
cat >&"$psql_input" <<'SQL'
WITH removed AS (
  DELETE FROM audit_events event USING audit_archive_selection selection
   WHERE event.id = selection.id RETURNING event.id
)
SELECT count(*) AS removed, count(*) = :expected_count AS complete FROM removed \gset
\if :complete
COMMIT;
\echo :removed
\else
ROLLBACK;
\echo audit_archive_rollback
\endif
SQL
if ! read -r -t 60 -u "$psql_output" removed || [ "$removed" != "$count" ]; then
  echo "Não foi possível confirmar a retenção da auditoria." >&2
  exit 1
fi
printf '%s eventos de auditoria arquivados em %s.\n' "$count" "$destination/$name"
