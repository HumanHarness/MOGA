-- Public links moved into their projects' rooms (hub/room-share.ts, docs/decisions/hub.md#public-shares): a link names
-- its room by the room's Durable Object id and a secret, and the room keeps its options and counts its visits, so
-- opening a link reads and writes no D1. The links made before are kept for their rooms to take (hub/legacy.ts): each
-- room takes its project's link the first time it is asked, and legacy_links keeps the one index an old link's URL
-- (sh_<22 letters>, no room in it) needs to find its room.
ALTER TABLE shares RENAME TO legacy_shares;
CREATE TABLE legacy_links (
  token TEXT PRIMARY KEY,         -- sh_ + 22 base32 letters: the old link, its secret the letters
  project TEXT NOT NULL           -- the project whose room keeps the link now
);
INSERT INTO legacy_links (token, project) SELECT token, project FROM legacy_shares;
