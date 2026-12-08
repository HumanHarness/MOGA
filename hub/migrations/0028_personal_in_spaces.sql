-- A person's curve presets and favorites are kept in their own space (hub/space-personal.ts,
-- docs/decisions/hub.md#personal-spaces); a package's count of who keeps it is its tally's, written to
-- packages.favorites. D1 keeps no row per person for either. MOGA was not public yet: nothing is carried over.
DROP TABLE IF EXISTS favorites;
DROP TABLE IF EXISTS curve_presets;
