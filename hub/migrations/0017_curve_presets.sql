-- A person's own curve presets (hub/curve-presets.ts, ops/curve-presets.ts): eases they keep to use in any project, made
-- on one computer and found on every other signed in to the same account. One row per preset, its id made where it was
-- made; a deleted one keeps its row (deleted = 1) so the deletion reaches the other computers, whose copy is older.
CREATE TABLE curve_presets (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  ease TEXT NOT NULL,             -- JSON: [x1, y1, x2, y2], "linear", { bounce, dur }, { stiffness, damping } or a named curve
  updated INTEGER NOT NULL,       -- ms since 1970, set where it changed: of two copies the later wins
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, id)
);
