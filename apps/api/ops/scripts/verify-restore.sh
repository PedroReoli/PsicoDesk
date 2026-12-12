#!/bin/sh
set -eu

# Restaura em um PostgreSQL descartável, sem rede e com a versão principal apropriada.
# Arquivos .age são abertos em diretório privado e removidos ao sair.
if [ "$#" -ne 1 ] || [ ! -s "$1" ]; then
  echo "uso: $0 arquivo.dump[.age]" >&2
  exit 2
fi
umask 077
temp_dir=$(mktemp -d)
container=
cleanup() {
  if [ -n "$container" ]; then docker rm -fv "$container" >/dev/null || :; fi
  rm -rf -- "$temp_dir"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

dump=$1
# Backups anteriores ao checksum continuam verificáveis por pg_restore e pelo envelope age.
if [ -f "$dump.sha256" ]; then
  expected=$(cat -- "$dump.sha256")
  actual=$(sha256sum < "$dump")
  [ "$expected" = "${actual%% *}" ] || { echo "checksum divergente" >&2; exit 1; }
fi
case "$dump" in
  *.age)
    : "${BACKUP_AGE_IDENTITY:?informe o arquivo da chave de recuperação age}"
    age -d -i "$BACKUP_AGE_IDENTITY" -o "$temp_dir/restore.dump" "$dump"
    dump=$temp_dir/restore.dump
    ;;
esac

container=$(docker run --detach --network none --env POSTGRES_HOST_AUTH_METHOD=trust \
  --env POSTGRES_DB=psicodesk_restore "${BACKUP_POSTGRES_IMAGE:-postgres:17.11-alpine3.24}")
attempt=0
until docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d psicodesk_restore >/dev/null; do
  attempt=$((attempt + 1))
  [ "$attempt" -lt 60 ] || { echo "PostgreSQL descartável indisponível" >&2; exit 1; }
  sleep 1
done
docker exec -i "$container" pg_restore --exit-on-error --no-owner --no-acl \
  -U postgres -d psicodesk_restore < "$dump"
docker exec "$container" psql -X -v ON_ERROR_STOP=1 -U postgres -d psicodesk_restore \
  -c 'DO $$ BEGIN IF NOT EXISTS (SELECT FROM schema_migrations) THEN RAISE EXCEPTION '\''migrations ausentes'\''; END IF; END $$;' \
  -c 'SELECT count(*) AS clinics FROM clinics; SELECT count(*) AS devices FROM devices; SELECT count(*) AS batches FROM batches;'
if [ -n "${BACKUP_EXPECT_CLINIC_ID:-}" ]; then
  docker exec -i "$container" psql -X -v ON_ERROR_STOP=1 -U postgres -d psicodesk_restore \
    -v clinic_id="$BACKUP_EXPECT_CLINIC_ID" <<'SQL'
SELECT 1 / count(*) FROM clinics WHERE id = :'clinic_id'::uuid;
SELECT 1 / count(*) FROM batches WHERE clinic_id = :'clinic_id'::uuid AND status = 'applied';
SELECT 1 / count(*) FROM audit_events WHERE clinic_id = :'clinic_id'::uuid AND action = 'batch.acknowledge';
SQL
fi
echo "restauração concluída em PostgreSQL descartável"
