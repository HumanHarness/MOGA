-- Which chunks a snapshot or a room uses moved into the spaces (hub/space.ts, docs/decisions/hub.md#quota): D1 keeps
-- one count per chunk, how many spaces hold it, so the sweep needs no row per chunk a save or a room uses. A step cut
-- off between a space and D1 leaves a count too high: a chunk kept too long, never one deleted in use.
ALTER TABLE chunks ADD COLUMN spaces INTEGER NOT NULL DEFAULT 0;
-- when the count last fell to 0: the sweep waits an hour after (a save may have just been told the Hub has it)
ALTER TABLE chunks ADD COLUMN released_at TEXT;
CREATE INDEX chunks_unheld ON chunks (spaces) WHERE spaces = 0;
-- snapshot_chunks and room_chunks are no longer written: each space is built from them once, and the daily cron empties
-- them when every space is.
