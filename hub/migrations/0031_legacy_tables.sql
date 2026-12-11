-- What a Hub kept in D1 before its projects, links, saves and personal data moved into rooms and spaces (0025 to 0029)
-- waits in legacy_* tables for each room and space to take it (hub/legacy.ts). A Hub that ran those migrations before
-- they kept anything (UAT, whose data then was not kept) gets the same tables, empty, so the code reads one shape.
CREATE TABLE IF NOT EXISTS legacy_links (token TEXT PRIMARY KEY, project TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS legacy_shares (
  token TEXT PRIMARY KEY, project TEXT NOT NULL UNIQUE, created_by TEXT NOT NULL, allow_copy INTEGER NOT NULL DEFAULT 1,
  start TEXT, include TEXT NOT NULL DEFAULT '', taken_down TEXT, views INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, allow_download INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS legacy_projects (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, latest TEXT, size INTEGER NOT NULL DEFAULT 0, published TEXT,
  title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '', license TEXT, cover TEXT,
  opens INTEGER NOT NULL DEFAULT 0, published_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, package TEXT,
  deleting_at TEXT
);
CREATE TABLE IF NOT EXISTS legacy_snapshots (
  id TEXT PRIMARY KEY, project TEXT NOT NULL, size INTEGER NOT NULL, files INTEGER NOT NULL, public INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS legacy_snapshot_chunks (snapshot TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (snapshot, hash));
CREATE TABLE IF NOT EXISTS legacy_room_chunks (project TEXT NOT NULL, hash TEXT NOT NULL, deleted_at TEXT, PRIMARY KEY (project, hash));
CREATE TABLE IF NOT EXISTS legacy_favorites (
  user_id TEXT NOT NULL, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, deleted_at TEXT,
  PRIMARY KEY (user_id, name)
);
CREATE TABLE IF NOT EXISTS legacy_curve_presets (
  user_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, ease TEXT NOT NULL, updated INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, id)
);
CREATE TABLE IF NOT EXISTS legacy_people (id TEXT, name TEXT, avatar TEXT, email TEXT, quota INTEGER);
CREATE INDEX IF NOT EXISTS legacy_snapshots_project ON legacy_snapshots (project);
CREATE INDEX IF NOT EXISTS legacy_snapshot_chunks_hash ON legacy_snapshot_chunks (hash);
CREATE INDEX IF NOT EXISTS legacy_room_chunks_hash ON legacy_room_chunks (hash);
CREATE INDEX IF NOT EXISTS legacy_favorites_user ON legacy_favorites (user_id);
