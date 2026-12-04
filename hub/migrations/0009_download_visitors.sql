-- Downloads counted once per visitor (hub/counts.ts, docs/decisions/hub.md#popularity): a package file (/v1/blobs) or a
-- shadcn item (/r/) adds to imports and downloads once per IP, package and UTC day. The IP is never kept: only an
-- HMAC-SHA256 of it under that day's random salt, and both are deleted after 2 days, so yesterday's visitors cannot be
-- told apart from anyone once their salt is gone. Counts made before this migration stay as they were.
CREATE TABLE download_salts (
  day TEXT PRIMARY KEY,           -- YYYY-MM-DD, UTC
  salt TEXT NOT NULL              -- 32 random bytes, hex
);
CREATE TABLE download_visitors (
  day TEXT NOT NULL,              -- YYYY-MM-DD, UTC
  visitor TEXT NOT NULL,          -- HMAC-SHA256(that day's salt, IP), hex
  name TEXT NOT NULL,             -- the package
  PRIMARY KEY (day, visitor, name)
);
-- An ES module a page imports with no build (/m/<package>/<component>.js) is loaded on every view of that page, so it
-- is not a download: it counts apart, all time on the package and per UTC day here, and no ranking reads it.
ALTER TABLE packages ADD COLUMN module_loads INTEGER NOT NULL DEFAULT 0;
CREATE TABLE module_loads (
  name TEXT NOT NULL,
  day TEXT NOT NULL,              -- YYYY-MM-DD, UTC
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (name, day)
);
