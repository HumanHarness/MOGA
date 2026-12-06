-- Who actually did what MOGA does (hub/audit.ts, docs/decisions/hub.md#admins): each publish, take-down, review,
-- trust, quota, plan, seats and move done as MOGA or by someone who runs the Hub. A staff member acting as MOGA
-- (x-moga-as: moga) is recorded by their own id; MOGA's admin token (break-glass) as 'moga'.
CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,            -- users.id of the person, or 'moga' (the admin token)
  as_moga INTEGER NOT NULL,       -- 1: done as MOGA (the token, or staff with x-moga-as); 0: staff as themselves
  action TEXT NOT NULL,           -- publish, yank, unlist, relist, delete, cover, review, user, plan, seats, move
  target TEXT NOT NULL,           -- the package (name or name@version), person, organization or request
  detail TEXT                     -- JSON: what was set or decided
);
CREATE INDEX audit_at ON audit (at);
CREATE INDEX audit_actor ON audit (actor, at);
