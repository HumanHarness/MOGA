-- Public links moved into their projects' rooms (hub/room-share.ts, docs/decisions/hub.md#public-shares): a link names
-- its room by the room's Durable Object id and a secret, and the room keeps its options and counts its visits, so
-- opening a link reads and writes no D1. MOGA was not public yet: the links made before are not carried over.
DROP TABLE shares;
