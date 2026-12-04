-- A bundle's media files (footage, sounds) are kept outside its .mogapkg, as chunks (the same chunks/<sha256 hex> cloud
-- projects use): the package's manifest lists each file's pieces, and this table which chunks each package content
-- needs, so they are never swept and anyone may fetch them while a version with that content is listed.
CREATE TABLE package_chunks (
  package TEXT NOT NULL,          -- the package's content hash (versions.hash)
  hash TEXT NOT NULL,             -- the chunk, sha256-<hex>
  PRIMARY KEY (package, hash)
);
CREATE INDEX package_chunks_hash ON package_chunks (hash);
