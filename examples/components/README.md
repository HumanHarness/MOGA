# Project components

Four components written for this project (`components/<tag>/component.tsx` + `schema.json`), each moved by M3 Expressive's own springs, tokens and shapes, and placed in `compositions/showcase.json` like kit components:

- `stat-tile`: the tile springs in, the number counts up and the bar fills; its badge is an `expressive-shape` layer of its own, sitting on it (`"on": "tile"`).
- `stagger-list`: rows enter one after another on the expressive spatial spring; the layer keyframes `selected` to move the selection.
- `nav-pill`: the indicator stretches as it moves (its leading edge on the fast spring, its trailing edge on the slow one).
- `expressive-shape`: one of the 26 M3 Expressive shapes, morphing through a list of them as the layer keyframes `step` on a spring. Its outlines and morph live in its own `shapes.ts`, so the component needs nothing from MOGA or a kit; the last scene keyframes it through six shapes under a typed caption.

```
node cli/moga.ts preview_component stat-tile --project examples/components
node cli/moga.ts render showcase --project examples/components
node cli/moga.ts ci --project examples/components
```

How to write one: `skills/component/SKILL.md`.
