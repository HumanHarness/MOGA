-- The audit trail is kept first in the space of whoever acted (hub/space-audit.ts, docs/decisions/hub.md#audit) and
-- copied here, numbered: a record sent again is kept once by where it came from (src: the space) and its number there.
-- Sessions are kept in each person's space alone (hub/space.ts); the tables nothing reads any more go.
ALTER TABLE audit ADD COLUMN src TEXT;
ALTER TABLE audit ADD COLUMN seq INTEGER;
CREATE UNIQUE INDEX audit_src_seq ON audit (src, seq);
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS download_visitors;
DROP TABLE IF EXISTS download_salts;
DROP TABLE IF EXISTS publishers;
DROP TABLE IF EXISTS reports;
