-- How many spaces hold each chunk, and its size, moved into the chunk ledger (hub/ledger.ts, docs/decisions/hub.md#chunk-ledger):
-- Durable Objects named by the first hex digits of the chunk's hash, so no upload, save or room edit writes D1. D1's rows wait
-- in legacy_chunks for each shard to take its own, once, the first time it is asked anything. A package's chunks keep their
-- size beside them (the Marketplace is D1's: a space's packages are read from here).
ALTER TABLE package_chunks ADD COLUMN size INTEGER NOT NULL DEFAULT 0;
UPDATE package_chunks SET size = coalesce((SELECT c.size FROM chunks c WHERE c.hash = package_chunks.hash), 0);
ALTER TABLE chunks RENAME TO legacy_chunks;
