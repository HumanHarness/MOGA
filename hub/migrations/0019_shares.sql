-- Public read-only links to cloud projects (hub/shares.ts, docs/decisions/hub.md#public-shares): one per project, an
-- unguessable token apart from the project's id that shows the project as it is now (its live-synced room, else its
-- newest cloud save), without its chats, history or anything private, to anyone, signed in or not. Whether it opens is
-- checked on every read against the owner's plan and, for an organization's project, its policy, so a lapsed plan or a
-- stricter policy pauses every link at once without touching this table.
CREATE TABLE shares (
  token TEXT PRIMARY KEY,          -- sh_ + 22 base32 letters
  project TEXT NOT NULL UNIQUE,    -- projects.id
  created_by TEXT NOT NULL,        -- users.id of who turned it on or last changed it
  allow_copy INTEGER NOT NULL DEFAULT 1,
  start TEXT,                      -- the composition it opens on, else the project's first
  include TEXT NOT NULL DEFAULT '', -- what it shows besides the work, ticked by its owner: chats,documents,feedback,history
  taken_down TEXT,                 -- MOGA's reason, when MOGA took it down
  views INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
