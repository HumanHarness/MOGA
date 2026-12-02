-- A publisher can take a whole package off the Hub (unlist: out of search, no more downloads; relist brings it back)
-- or delete it (its rows go, and its files from R2). Single versions are still taken down with yank.
ALTER TABLE packages ADD COLUMN listed INTEGER NOT NULL DEFAULT 1;
