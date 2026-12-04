-- Public projects moved into the Marketplace (hub/move-projects.ts, docs/decisions/hub.md#project-packages): a project
-- is published as a package of kind "project" now. A public project that moved names the package it became and is no
-- longer public itself; one that could not move (a licence the Marketplace refuses) stays as it was.
ALTER TABLE projects ADD COLUMN package TEXT;
