# Data motion

Six components that each turn one kind of figure into a moving moment, filed in the library folder `data-motion` with the `data-motion` guide that teaches an agent to pick, place and time them. They travel as one bundle, `@moga/data-motion`.

| Tag              | What it draws                                                                                          | Keyable          |
| ---------------- | ------------------------------------------------------------------------------------------------------ | ---------------- |
| `bar-chart`      | bars growing one after another, each value counting at its bar's end; rows or columns, one highlighted | `focus`          |
| `line-chart`     | a line drawing itself with a soft area, a marker on its tip reading the value and landing on the last  | `focus`          |
| `ring-stat`      | a ring filling to a share, the number in its middle counting with it, its label under it               | `value`, `focus` |
| `count-up`       | one big number whose digits spin like slot reels and land left to right; plain or on a tile with a bar | `focus`          |
| `dumbbell-chart` | before and after per row: a hollow dot, a bar stretching to a filled one, the change in a chip         | `focus`          |
| `unit-grid`      | a waffle of cells rippling in, the filled ones popping in reading order while the number counts        | `value`, `focus` |

Data is written by hand (`"Q1: 12, Q2: 18"`, `"Render: 12 > 41"` for before and after). Colours are the scheme's roles, so light, dark and the project's seed all work. `compositions/showcase.json` plays every component, light and dark.

```
node scripts/official-package.ts data-motion [project…]     # pack out/packages/moga-data-motion-<v>.mogapkg, import it into each project
node scripts/official-package.ts data-motion --publish      # and publish it to MOGA Hub as MOGA (staff signed in)
node cli/moga.ts render showcase --project examples/data-motion
node cli/moga.ts ci --project examples/data-motion
```

Each folder keeps its own copy of `data.ts` (the shared curves, data parsing, number format and sizes), so it builds alone; keep the copies the same.
