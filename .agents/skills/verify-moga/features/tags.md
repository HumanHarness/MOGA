# Tags: on library items, from the agent, in packages

## Sub-features

- `tag { items, add, remove, set }` puts tags on library items ({kind, name} as `browse` lists them) or takes them off. A tag is normalised one way everywhere (`ops/tags.ts`: trimmed, Latin lowercase, spaces as `-`, at most 24 characters, any language); an item keeps at most 8. Kept in `library/folders.json` `tags`, beside where the item is filed; renames and deletes keep it in step.
- `browse` gives each row its tags (its own, plus what `describe` gave it) and `tags` (the view's tags, most used first); `browse { tag }` narrows to one. `search` matches tags, and `#tag` in `q` keeps only tagged hits.
- The agent may pass `tags` (optional, at most 5 kept) to `new_component`, `put_component`, `put_asset`, `new_composition`, `put_composition`; `describe { tags }` already took them.
- Packages: `pack_component`, `pack_folder`, `pack_project_package` and `hub_publish` take `tags` (default: `package_tags`, what the items carry); the manifest's `tags` (and a bundle item's) sit outside the content hash. `import_package` / `hub_import` put them on what they bring.
- MOGA Hub: a package's tags are its newest listed version's (`package_tags`, migration 0011). `hub_search { tag }` (`/v1/packages?tag=`) narrows to one, and a word in the query matches a tag; cards carry `tags`. `hub_hot_tags` (`/v1/tags/hot?limit=&kind=`) ranks tags by listed packages, lifted by their downloads in the last 30 days, at least 2 packages each. Moved public projects keep their old tags.
- Studio Marketplace: the panel shows the Hub's hot tags as small chips under the kind chips (`market-tags`), following the kind picked; one picked narrows the list (`hub_search { tag }`); the start screen's 发现项目 has its own row for projects (`explore-tags`). A Hub without tags shows no row.
- Studio: a picked row's tag button (or the right-click menu's 标签…) opens the editor (its tags with ×, a field, the project's other tags); several picked are tagged together; rows and cards show `#tag` in a muted line; the filter menu has a 标签 section and the tag on shows as a chip under the search. The publish dialog has 标签, prefilled.

## How to get to it (user POV)

Library › pick a row › the tag button (or right-click › 标签…). Library › filter button › 标签. Right-click a component › 发布到素材市场 › 标签.

## Driving it with verify-moga

```bash
node cli/moga.ts tag --project $RUN/project --items '[{"kind":"composition","name":"main"}]' --add '["Intro","Bold Look"]'
node cli/moga.ts browse --project $RUN/project --tag intro | jq -c '{items: [.items[] | {kind, name, tags}], tags}'
node cli/moga.ts search --project $RUN/project '#intro'
node cli/moga.ts package_tags --project $RUN/project --whole_project true
MOGA_HUB_URL=http://127.0.0.1:8788 node cli/moga.ts hub_hot_tags --project $RUN/project
MOGA_HUB_URL=http://127.0.0.1:8788 node cli/moga.ts hub_search --project $RUN/project --tag data
```

Studio: press `item-composition-main`, then `tags-composition-main`, type in `tags-field-composition-main` and Enter; `tagline-composition-main` shows it. `library-filter` › `tag-intro`; `active-tag` shows under the search.

## Gotchas

- Feedback marks keep their own tags (a phrase's). A rule row carries no tags of its own (its severity is in its detail).
- A package's tags given to `hub_publish` are exactly those; leave them out for the default.
