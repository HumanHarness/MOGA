-- May anyone holding a public link download the whole project, its media included, as one .moga file
-- (hub/shares.ts, docs/decisions/hub.md#public-shares)? Off unless its owner turns it on.
ALTER TABLE shares ADD COLUMN allow_download INTEGER NOT NULL DEFAULT 0;
