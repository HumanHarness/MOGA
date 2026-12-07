-- A cloud project being deleted (hub/project-life.ts, docs/decisions/sync.md#delete): the row stays, marked, until its
-- room is emptied and its space has let go of it, so a room, a save or an upload never sees it live in between, and the
-- daily cron finishes a deletion that stopped half way.
ALTER TABLE projects ADD COLUMN deleting_at TEXT;
