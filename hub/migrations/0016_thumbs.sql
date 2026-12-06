-- Thumbnails (hub/worker.ts, ops/thumb.ts): each cover again as a 640-pixel-wide WebP, which a card shows instead of
-- the 1920×1080 PNG (about 15 KB instead of 200–700 KB, and a twelfth of the memory once decoded). The publisher's MOGA
-- makes them and sends them after the package (PUT /v1/previews/<hash>/<theme>.640.webp).
-- versions.thumbs: { "light": "<v>", "dark": "<v>" }, each the start of the thumbnail's sha256 (the ?v= of its URL, so
-- a new one is never served from a cache); packages.cover_thumb: the R2 key of the chosen cover's. NULL: none (an
-- older MOGA published it, or its covers changed since; scripts/hub-thumbs-backfill.ts makes the missing ones).
-- An item's thumbnails are in versions.items, beside its previews.
ALTER TABLE versions ADD COLUMN thumbs TEXT;
ALTER TABLE packages ADD COLUMN cover_thumb TEXT;
