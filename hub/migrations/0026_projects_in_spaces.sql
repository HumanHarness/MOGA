-- A cloud project is kept in its room (its record, hub/room-meta.ts) and its space (its list, hub/space-projects.ts):
-- D1 keeps no row per project (docs/decisions/hub.md#project-lists). The public projects' gallery and its opens went
-- with it (a project is shared as a package), and the chunk tables the spaces were first built from (every space is).
-- MOGA was not public yet: nothing is carried over.
DROP TABLE IF EXISTS project_opens;
DROP TABLE IF EXISTS projects;
DROP TABLE IF EXISTS snapshot_chunks;
DROP TABLE IF EXISTS room_chunks;
