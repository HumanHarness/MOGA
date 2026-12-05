-- Upload review (hub/review.ts, docs/decisions/hub.md#review): what a person publishes is private until MOGA approves a
-- publication request, unless they are a trusted publisher. A private package keeps every URL a public one has (its
-- page, its file, its covers) but is in no list: not in search, items, hot tags or the registry index. Every package
-- published before this stays public (grandfathered), and nobody is trusted yet.
ALTER TABLE packages ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public'; -- public | private
ALTER TABLE packages ADD COLUMN review TEXT;        -- NULL (never asked) | pending | approved | rejected
ALTER TABLE packages ADD COLUMN review_reason TEXT; -- why it was rejected, shown to its owner
ALTER TABLE users ADD COLUMN trusted INTEGER NOT NULL DEFAULT 0;
-- Each request to make a package public, and what MOGA decided: the review queue and its history. The package row holds
-- the current state (review), so cards read it without a join.
CREATE TABLE review_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,             -- the package
  version TEXT,                   -- its newest version when asked
  owner TEXT NOT NULL,            -- users.id of who asked
  state TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  reason TEXT,                    -- why it was rejected
  created_at TEXT NOT NULL,
  decided_at TEXT,
  decided_by TEXT                 -- 'moga' (the admin token)
);
CREATE INDEX review_requests_state ON review_requests (state, created_at);
CREATE INDEX review_requests_name ON review_requests (name);
CREATE INDEX packages_owner_visibility ON packages (owner, visibility);
