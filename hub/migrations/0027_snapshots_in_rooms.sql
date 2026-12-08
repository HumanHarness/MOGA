-- A cloud project's saves are kept in its room beside its record (hub/room-meta.ts, docs/decisions/hub.md#project-rooms),
-- each saved in the room's turn so a move or a deletion never races it: D1 keeps no row per save. MOGA was not public
-- yet: nothing is carried over.
DROP TABLE IF EXISTS snapshots;
