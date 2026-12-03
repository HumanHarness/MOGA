-- Popularity (hub/worker.ts): downloads counted per UTC day, so the rankings can weigh the last week (hot) against the
-- week before (rising); and favorites, a package a signed-in person keeps. A favorite outlives its package: when the
-- package is taken off the Hub it stays on the person's list marked unavailable, until they remove it.
CREATE TABLE downloads (
  name TEXT NOT NULL,
  day TEXT NOT NULL,              -- YYYY-MM-DD, UTC
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (name, day)
);
CREATE TABLE favorites (
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '', -- the package's title when it was favorited, shown once the package is deleted
  created_at TEXT NOT NULL,
  deleted_at TEXT,                -- set when the package itself was deleted (a new package may later take the name)
  PRIMARY KEY (user_id, name)
);
CREATE INDEX favorites_name ON favorites (name);
ALTER TABLE packages ADD COLUMN favorites INTEGER NOT NULL DEFAULT 0;
