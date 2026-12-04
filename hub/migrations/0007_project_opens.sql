-- Public projects' opens counted per UTC day (hub/projects.ts), as packages' downloads are (0005): the start screen's
-- 发现项目 ranks them hot (opens in the last 7 days) and rising (the gain over the week before).
CREATE TABLE project_opens (
  project TEXT NOT NULL,
  day TEXT NOT NULL,              -- YYYY-MM-DD, UTC
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project, day)
);
