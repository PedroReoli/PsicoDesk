CREATE TABLE IF NOT EXISTS local_roles (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL COLLATE NOCASE UNIQUE,
 base TEXT NOT NULL CHECK(base IN ('psychologist','receptionist','finance')),
 version INTEGER NOT NULL CHECK(version>0),
 policy_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS local_role_members (
 user_id TEXT PRIMARY KEY REFERENCES users(id),
 role_id TEXT NOT NULL REFERENCES local_roles(id)
);
CREATE INDEX IF NOT EXISTS local_members_by_role ON local_role_members(role_id);
