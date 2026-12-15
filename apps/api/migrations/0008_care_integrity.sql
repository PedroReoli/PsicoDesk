-- The application role also updates scheduling and demographics on this table.
-- Preserve authorship even when a caller bypasses the HTTP service.
CREATE FUNCTION healthly_guard_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.module IN ('records','payments') OR TG_OP='DELETE' THEN
    RAISE EXCEPTION 'Append-only entry' USING ERRCODE='23514';
  END IF;
  IF (NEW.clinic_id,NEW.id,NEW.module,NEW.created_at,NEW.created_by)
       IS DISTINCT FROM (OLD.clinic_id,OLD.id,OLD.module,OLD.created_at,OLD.created_by)
     OR NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Invalid entry revision' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER healthly_entry_integrity BEFORE UPDATE OR DELETE ON clinic_entries
  FOR EACH ROW EXECUTE FUNCTION healthly_guard_entry();
