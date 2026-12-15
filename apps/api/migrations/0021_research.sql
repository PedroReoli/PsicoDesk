CREATE TABLE clinic_research (
  clinic_id uuid NOT NULL,
  id uuid NOT NULL,
  protocol_id uuid NOT NULL,
  previous_id uuid,
  author_id uuid NOT NULL,
  sequence bigint GENERATED ALWAYS AS IDENTITY,
  ciphertext bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (clinic_id,id),
  UNIQUE (clinic_id,protocol_id,id),
  UNIQUE (clinic_id,previous_id),
  CHECK ((previous_id IS NULL AND protocol_id=id) OR
         (previous_id IS NOT NULL AND previous_id<>id AND protocol_id<>id)),
  FOREIGN KEY (clinic_id,protocol_id,previous_id) REFERENCES clinic_research(clinic_id,protocol_id,id),
  FOREIGN KEY (clinic_id,author_id) REFERENCES clinic_staff(clinic_id,id)
);
CREATE INDEX clinic_research_list ON clinic_research(clinic_id,sequence DESC);
CREATE INDEX clinic_research_history ON clinic_research(clinic_id,protocol_id,sequence DESC);
CREATE TRIGGER research_integrity BEFORE UPDATE OR DELETE ON clinic_research
  FOR EACH ROW EXECUTE FUNCTION healthly_guard_restricted_note();
