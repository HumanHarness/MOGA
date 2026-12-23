-- Written before POST /organizations. A Worker can die before learning the WorkOS id.
CREATE TABLE org_creates (
  token TEXT PRIMARY KEY,
  org TEXT,
  due INTEGER NOT NULL,
  missing_since INTEGER
);
CREATE INDEX org_creates_due ON org_creates(due);
