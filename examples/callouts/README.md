# Callouts

Five components for the moments an explainer is built from, filed in the library folder `callouts` with the `callouts` guide that teaches an agent to pick, place and time them. They travel as one bundle, `@moga/callouts`.

| Tag            | What it draws                                                                                                | Keyable             |
| -------------- | ------------------------------------------------------------------------------------------------------------ | ------------------- |
| `chapter-card` | a section break: the number hits hard, a rule draws out, the kicker and title rise out of their masks        | `focus`             |
| `marker-text`  | a line whose key words are marked by hand, one after another: highlight, underline, circle or strike-through | `focus`             |
| `arrow-note`   | a note that pops in and a hand-drawn arrow that draws to its target, stopping short, its head flicking on    | `tx`, `ty`, `focus` |
| `step-flow`    | numbered steps in a row, the line filling from one to the next as each lights up                             | `active`, `focus`   |
| `hub-spokes`   | a hub with spokes drawing out to the items around it, a pulse running along each while it holds              | `focus`             |

Strokes wobble like a hand's but are the same every render. Colours are the scheme's roles, so light, dark and the project's seed all work. `compositions/showcase.json` plays every component, light and dark.

```
node scripts/official-package.ts callouts [project…]     # pack out/packages/moga-callouts-<v>.mogapkg, import it into each project
node scripts/official-package.ts callouts --publish      # and publish it to MOGA Hub as MOGA (staff signed in)
node cli/moga.ts render showcase --project examples/callouts
node cli/moga.ts ci --project examples/callouts
```

Each folder keeps its own copy of `note.ts` (the shared curves, sizes and helpers), so it builds alone; keep the copies the same.
