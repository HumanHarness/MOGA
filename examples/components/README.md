# Project components

Four components written for this project (`components/<tag>/component.tsx` + `schema.json`), each moved by M3 Expressive's own springs, tokens and shapes, and placed in `compositions/showcase.json` like kit components:

- `stat-tile`: the tile springs in, the number counts up, the bar fills, and a kit `<m3e-shape>` badge pops in and morphs.
- `stagger-list`: rows enter one after another on the expressive spatial spring; the layer keyframes `selected` to move the selection.
- `nav-pill`: the indicator stretches as it moves (its leading edge on the fast spring, its trailing edge on the slow one).
- `shape-beat`: a kit shape morphs through M3's shapes on a beat, and a caption types under it.

```
node cli/moga.ts preview_component stat-tile --project examples/components
node cli/moga.ts render showcase --project examples/components
node cli/moga.ts ci --project examples/components
```

How to write one: `skills/component/SKILL.md`.
