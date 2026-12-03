-- Whole projects on the Hub (hub/projects.ts). Saving a project to the cloud keeps a snapshot of its files; its owner
-- alone sees it. Publishing makes one snapshot public, listed for anyone to open a copy of. A snapshot's manifest (each
-- file's path, size, sha256 and the chunks it is cut into) lives in R2 at snapshots/<id>.json; each chunk (at most
-- 32 MB) lives in R2 at chunks/<sha256 hex>, once, whichever projects use it.
CREATE TABLE projects (
  id TEXT PRIMARY KEY,            -- pj_<random>
  owner TEXT NOT NULL,            -- users.id, or 'moga'
  name TEXT NOT NULL,             -- the project's name (moga.json name)
  latest TEXT,                    -- the newest snapshot
  size INTEGER NOT NULL DEFAULT 0, -- the newest snapshot's bytes
  published TEXT,                 -- the public snapshot; NULL while the project is private
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',  -- comma-separated
  license TEXT,
  cover TEXT,                     -- R2 key of a picture the owner chose
  opens INTEGER NOT NULL DEFAULT 0, -- how often someone opened a copy of the public snapshot
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX projects_owner ON projects (owner);
CREATE TABLE snapshots (
  id TEXT PRIMARY KEY,            -- sn_<random>
  project TEXT NOT NULL,
  size INTEGER NOT NULL,          -- the bytes of its files
  files INTEGER NOT NULL,
  public INTEGER NOT NULL DEFAULT 0, -- made to be published: no chats, no paths of the owner's computer
  created_at TEXT NOT NULL
);
CREATE INDEX snapshots_project ON snapshots (project, created_at);
CREATE TABLE chunks (
  hash TEXT PRIMARY KEY,          -- sha256-<hex>
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE snapshot_chunks (
  snapshot TEXT NOT NULL,
  hash TEXT NOT NULL,
  PRIMARY KEY (snapshot, hash)
);
CREATE INDEX snapshot_chunks_hash ON snapshot_chunks (hash);
-- How many bytes a person may keep in the cloud; NULL: the Hub's default (HUB_QUOTA, else 1 GB).
ALTER TABLE users ADD COLUMN quota INTEGER;
