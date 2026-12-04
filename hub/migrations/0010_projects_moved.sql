-- Public projects moved into the Marketplace (hub/move-projects.ts, docs/decisions/hub.md#project-packages): a project
-- is published as a package of kind "project" now. A public project that moved names the package it became and leaves
-- the list of public projects (its public snapshot is kept, so the Worker before this lists it again); one that could
-- not move (a licence the Marketplace refuses) stays as it was.
ALTER TABLE projects ADD COLUMN package TEXT;
