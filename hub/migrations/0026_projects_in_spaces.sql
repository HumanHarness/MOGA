-- A cloud project is kept in its room (its record, hub/room-meta.ts) and its space (its list, hub/space-projects.ts):
-- D1 keeps no row per project (docs/decisions/hub.md#project-lists). The public projects' gallery and its opens went
-- with it (a project is shared as a package). The projects made before are kept, with the chunk tables a space never
-- built since 0014 still needs, for their rooms and spaces to take (hub/legacy.ts), and deleted as each is taken.
DROP TABLE IF EXISTS project_opens;
ALTER TABLE projects RENAME TO legacy_projects;
ALTER TABLE snapshot_chunks RENAME TO legacy_snapshot_chunks;
ALTER TABLE room_chunks RENAME TO legacy_room_chunks;
