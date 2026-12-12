-- Execute as the table owner with psql -v runtime_role=... -v archive_role=...
\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('psicodesk.runtime_role', :'runtime_role', true);
SELECT set_config('psicodesk.archive_role', :'archive_role', true);

DO $$
DECLARE
  runtime text := current_setting('psicodesk.runtime_role');
  archiver text := current_setting('psicodesk.archive_role');
  owner oid;
BEGIN
  IF runtime = archiver OR runtime = current_user OR archiver = current_user THEN
    RAISE EXCEPTION 'Use papéis separados para API, arquivo e DDL.';
  END IF;
  FOR owner IN
    SELECT relowner FROM pg_class WHERE oid = 'audit_events'::regclass
    UNION SELECT nspowner FROM pg_namespace WHERE oid = (
      SELECT relnamespace FROM pg_class WHERE oid = 'audit_events'::regclass
    )
    UNION SELECT datdba FROM pg_database WHERE datname = current_database()
  LOOP
    IF pg_has_role(runtime, owner, 'MEMBER') OR pg_has_role(archiver, owner, 'MEMBER') THEN
      RAISE EXCEPTION 'Reserve a propriedade do banco, schema e trilha ao papel de DDL.';
    END IF;
  END LOOP;
END $$;

REVOKE ALL ON audit_events FROM PUBLIC, :"runtime_role", :"archive_role";
GRANT SELECT, INSERT ON audit_events TO :"runtime_role";
GRANT SELECT, DELETE ON audit_events TO :"archive_role";

DO $$
DECLARE
  runtime text := current_setting('psicodesk.runtime_role');
  archiver text := current_setting('psicodesk.archive_role');
BEGIN
  IF has_table_privilege(runtime, 'audit_events', 'UPDATE, DELETE, TRUNCATE')
    OR has_table_privilege(archiver, 'audit_events', 'INSERT, UPDATE, TRUNCATE')
    OR pg_has_role(runtime, archiver, 'MEMBER') THEN
    RAISE EXCEPTION 'Um papel ainda pode alterar a trilha por privilégios herdados ou propriedade.';
  END IF;
END $$;
COMMIT;
