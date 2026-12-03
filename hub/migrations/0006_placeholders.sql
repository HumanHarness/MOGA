-- Placeholders (hub/worker.ts, ops/placeholder.ts): each cover's ThumbHash in base64, a blurred stand-in a card shows
-- until the picture has loaded. versions.placeholders: { "light": "…", "dark": "…" } for the covers packed with the
-- version; packages.cover_placeholder: the chosen cover's. NULL: none (published before placeholders; the backfill
-- script, scripts/hub-placeholders.ts, works them out).
ALTER TABLE versions ADD COLUMN placeholders TEXT;
ALTER TABLE packages ADD COLUMN cover_placeholder TEXT;
