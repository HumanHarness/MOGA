-- Accounts (hub/worker.ts): people sign in with WorkOS (Google or GitHub) to publish; anyone still searches and imports.
CREATE TABLE users (
  id TEXT PRIMARY KEY,            -- the WorkOS user id
  name TEXT NOT NULL DEFAULT '',  -- shown on their packages; theirs to change
  avatar TEXT,                    -- R2 key of a picture they chose, or the URL their sign-in brought
  email TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,    -- sha256 of the token the client keeps
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
ALTER TABLE packages ADD COLUMN owner TEXT;  -- users.id, or 'moga' for packages MOGA itself publishes
ALTER TABLE packages ADD COLUMN projects INTEGER NOT NULL DEFAULT 0; -- how many projects imported it
CREATE TABLE imports (
  name TEXT NOT NULL,
  project TEXT NOT NULL,          -- an opaque id the client sends for its project (never its path)
  created_at TEXT NOT NULL,
  PRIMARY KEY (name, project)
);
UPDATE packages SET owner = 'moga' WHERE owner IS NULL;
