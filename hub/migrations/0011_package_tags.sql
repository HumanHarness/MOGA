-- Tags (hub/tags.ts, docs/decisions/hub.md#tags): what the Marketplace finds a package by, its newest listed version's
-- (moga-package.json "tags", else what its items carry), rewritten whenever that version changes. Search filters by a
-- tag (?tag=) and GET /v1/tags/hot counts them. Filled here from the newest listed versions' manifests, and from the
-- comma-separated tags of the public projects that moved into the Marketplace (migration 0010), written as tags are:
-- trimmed, lowercase, spaces as hyphens, at most 24 characters.
CREATE TABLE package_tags (
  name TEXT NOT NULL,
  tag TEXT NOT NULL,
  PRIMARY KEY (name, tag)
);
CREATE INDEX package_tags_tag ON package_tags (tag);
INSERT OR IGNORE INTO package_tags (name, tag)
  SELECT p.name, substr(replace(lower(trim(j.value)), ' ', '-'), 1, 24)
  FROM packages p JOIN versions v ON v.name = p.name AND v.version = p.latest, json_each(v.manifest, '$.tags') j
  WHERE p.latest IS NOT NULL AND json_valid(v.manifest) AND j.type = 'text' AND trim(j.value) != '';
WITH RECURSIVE split(name, tag, rest) AS (
  SELECT package, '', tags || ',' FROM projects WHERE package IS NOT NULL AND tags != ''
  UNION ALL
  SELECT name, trim(substr(rest, 1, instr(rest, ',') - 1)), substr(rest, instr(rest, ',') + 1) FROM split WHERE rest != ''
)
INSERT OR IGNORE INTO package_tags (name, tag)
  SELECT name, substr(replace(lower(tag), ' ', '-'), 1, 24) FROM split WHERE tag != '';
