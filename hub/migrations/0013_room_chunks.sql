-- Live sync's media (hub/room.ts, docs/decisions/sync.md#media): the chunks a project's room points at, by the files
-- its copies keep (a video in media/, a picture in library/). They count in the owner's space like a snapshot's, the
-- owner reads them as a snapshot's, and the sweep keeps them. A chunk no file of the room points at any more is
-- marked deleted_at: it stays 30 days, outside the quota, so a delete can be undone or the history brought back, then
-- the sweep may take it.
CREATE TABLE room_chunks (
  project TEXT NOT NULL,   -- the room, which is its cloud project (projects.id)
  hash TEXT NOT NULL,      -- chunks.hash
  deleted_at TEXT,         -- NULL while a file points at it; when the last one stopped
  PRIMARY KEY (project, hash)
);
CREATE INDEX room_chunks_hash ON room_chunks (hash);
