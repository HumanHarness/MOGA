-- A person's curve presets and favorites are kept in their own space (hub/space-personal.ts,
-- docs/decisions/hub.md#personal-spaces); a package's count of who keeps it is its tally's, written to
-- packages.favorites. D1 keeps no row per person for either. Those kept before are kept for each person's space to
-- take the first time it is asked (hub/legacy.ts).
ALTER TABLE favorites RENAME TO legacy_favorites;
ALTER TABLE curve_presets RENAME TO legacy_curve_presets;
