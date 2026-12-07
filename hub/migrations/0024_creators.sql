-- Marketplace creators (hub/creators.ts, docs/decisions/hub.md#creators): only a creator may ask for a package to be
-- listed on the Marketplace. A person becomes one by showing the Hub a pass from trymoga.app's invite codes (the code
-- redeemed with an email, worker/beta in moga-site); the Hub keeps the beta member it names, so one invite makes one
-- creator. Staff may also make someone a creator by hand (creator = 'staff'). Anyone signed in still publishes to their
-- private space.
ALTER TABLE users ADD COLUMN creator TEXT;     -- the beta member id (mem_…), 'staff', or NULL (not a creator)
ALTER TABLE users ADD COLUMN creator_at TEXT;  -- when they became one
CREATE UNIQUE INDEX users_creator ON users (creator) WHERE creator IS NOT NULL AND creator != 'staff';
