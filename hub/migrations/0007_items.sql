-- Items (hub/worker.ts GET /v1/items): what each version holds, one by one, so the market can list a bundle's components,
-- skills, rules, colour looks and tokens on their own, and a person can import just one (hub_import items). A JSON
-- array of { kind, name, title, description } (ops/package-format.ts itemsOf), worked out when the version is
-- published; a component package holds its one component. NULL: published before items (scripts/hub-items.ts fills it).
ALTER TABLE versions ADD COLUMN items TEXT;
