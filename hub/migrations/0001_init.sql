-- MOGA Hub: the online library of component packages (hub/worker.ts). Packages themselves live in R2 by content hash.
CREATE TABLE packages (
  name TEXT PRIMARY KEY,          -- @scope/name or name
  scope TEXT,                     -- @scope, or NULL
  kind TEXT NOT NULL,             -- component
  tag TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  license TEXT NOT NULL DEFAULT '',
  latest TEXT,                    -- the newest listed version, NULL when none is listed
  imports INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE versions (
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  hash TEXT NOT NULL,
  size INTEGER NOT NULL,
  manifest TEXT NOT NULL,         -- moga-package.json as published
  previews TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL DEFAULT 'listed', -- listed | yanked
  reason TEXT,                    -- why it was taken down
  publisher TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (name, version)
);
CREATE INDEX versions_hash ON versions (hash);
CREATE TABLE publishers (
  scope TEXT PRIMARY KEY,         -- @acme
  workos_org_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | suspended
  created_at TEXT NOT NULL
);
CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  reason TEXT NOT NULL,
  reporter TEXT,
  created_at TEXT NOT NULL
);
