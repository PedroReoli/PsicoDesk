CREATE TABLE clinic_roles (
  clinic_id uuid NOT NULL REFERENCES clinics(id),
  id uuid NOT NULL,
  name text NOT NULL,
  permissions jsonb NOT NULL,
  linked_patients_only boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (clinic_id, id)
);
CREATE UNIQUE INDEX clinic_roles_name ON clinic_roles (clinic_id, lower(name));

CREATE TABLE clinic_staff (
  clinic_id uuid NOT NULL REFERENCES clinics(id),
  id uuid NOT NULL,
  username text NOT NULL,
  name text NOT NULL,
  role_id uuid,
  password_hash text,
  activation_hash text,
  activation_expires_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (clinic_id, id),
  UNIQUE (clinic_id, username),
  FOREIGN KEY (clinic_id, role_id) REFERENCES clinic_roles(clinic_id, id)
);
CREATE UNIQUE INDEX clinic_single_owner ON clinic_staff (clinic_id) WHERE role_id IS NULL;

CREATE TABLE clinic_sessions (
  token_hash text PRIMARY KEY,
  clinic_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  FOREIGN KEY (clinic_id, staff_id) REFERENCES clinic_staff(clinic_id, id) ON DELETE CASCADE
);
CREATE INDEX clinic_sessions_staff ON clinic_sessions (clinic_id, staff_id);

CREATE TABLE clinic_entries (
  clinic_id uuid NOT NULL REFERENCES clinics(id),
  id uuid NOT NULL,
  module text NOT NULL CHECK (module IN ('patients','schedule','records','billing','payments','documents')),
  patient_id uuid,
  professional_id uuid,
  related_id uuid,
  created_by uuid,
  starts_at timestamptz,
  ends_at timestamptz,
  occupies_slot boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ciphertext bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_id, id),
  FOREIGN KEY (clinic_id, patient_id) REFERENCES clinic_entries(clinic_id, id),
  FOREIGN KEY (clinic_id, related_id) REFERENCES clinic_entries(clinic_id, id),
  FOREIGN KEY (clinic_id, professional_id) REFERENCES clinic_staff(clinic_id, id),
  FOREIGN KEY (clinic_id, created_by) REFERENCES clinic_staff(clinic_id, id)
);
CREATE INDEX clinic_entries_module ON clinic_entries (clinic_id, module, created_at DESC, id DESC);
CREATE INDEX clinic_entries_payments ON clinic_entries (clinic_id, related_id) WHERE module='payments';
CREATE INDEX clinic_entries_schedule ON clinic_entries (clinic_id, professional_id, starts_at)
  WHERE occupies_slot;
CREATE TABLE clinic_patient_links (
  clinic_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  PRIMARY KEY (clinic_id, patient_id, staff_id),
  FOREIGN KEY (clinic_id, patient_id) REFERENCES clinic_entries(clinic_id, id),
  FOREIGN KEY (clinic_id, staff_id) REFERENCES clinic_staff(clinic_id, id)
);
CREATE INDEX clinic_patient_links_staff ON clinic_patient_links (clinic_id, staff_id, patient_id);

CREATE TABLE clinic_imports (
  code_hash text PRIMARY KEY,
  clinic_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  payload_hash text,
  result jsonb,
  FOREIGN KEY (clinic_id, owner_id) REFERENCES clinic_staff(clinic_id, id)
);
CREATE INDEX clinic_imports_clinic ON clinic_imports(clinic_id);
