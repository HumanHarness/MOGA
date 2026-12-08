-- A person's profile (name, picture, email) and MOGA's setting of their storage are kept in their own space
-- (hub/space-personal.ts, hub/people.ts, docs/decisions/hub.md#personal-spaces). D1's users row is the Marketplace's:
-- only a person it shows (they published, redeemed a creator's invite, or MOGA trusts them) has one, its name and
-- picture written by their space, stamped (updated_at), beside the Marketplace's own flags. Everyone's profile and
-- storage setting is first kept for their space to take the first time it is asked (hub/legacy.ts); then the rows of
-- people the Marketplace does not show go.
CREATE TABLE legacy_people AS SELECT id, name, avatar, email, quota FROM users;
ALTER TABLE users DROP COLUMN email;
ALTER TABLE users DROP COLUMN quota;
DELETE FROM users
WHERE trusted = 0 AND creator IS NULL AND id NOT IN (SELECT owner FROM packages WHERE owner IS NOT NULL);
