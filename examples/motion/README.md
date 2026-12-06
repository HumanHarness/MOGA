# Motion components

Six components that each carry one kind of motion graphic as a single element, filed in the library folder `motion` with the `motion-cards` guide that teaches an agent to place and key them. They travel as one bundle, `@moga/motion`.

| Tag              | What it draws                                                                                 | Keyable              |
| ---------------- | --------------------------------------------------------------------------------------------- | -------------------- |
| `title-card`     | rule, kicker, title rising out of its mask word by word, subtitle; a slow push while it holds | `tracking`, `focus`  |
| `lower-third`    | accent bar, a plate wiping open from it, name and role; read twice, out in reverse            | `focus`              |
| `list-reveal`    | heading, then each item's marker popping and its line rising, paced by reading time           | `active`, `focus`    |
| `quote-card`     | opening mark, words in reading order, attribution; an accent underline under `mark`           | `highlight`, `focus` |
| `end-card`       | name, a call to action on a pill that springs up, a line under it; holds to the end           | `press`, `focus`     |
| `subtitle-track` | one line at a time on a dark plate, cut on and off at its cue                                 | `lift`               |

Each leaves so it is gone at its element's end (or after `hold` seconds), so a person times it on the timeline. `compositions/showcase.json` places all six, keying `active`, `lift` and `press`.

```
node scripts/motion-package.ts [project…]     # pack out/packages/moga-motion-<v>.mogapkg, import it into each project
node scripts/motion-package.ts --publish      # and publish it to MOGA Hub as MOGA (staff signed in)
node cli/moga.ts render showcase --project examples/motion
node cli/moga.ts ci --project examples/motion
```

Each folder keeps its own copy of `motion.ts` (the shared curves, reading time and text split), so it builds alone; keep the copies the same.
