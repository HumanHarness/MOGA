# Kinetic type

Five components that each carry one kind of moving type as a single element, filed in the library folder `kinetic-type` with the `kinetic-type` guide that teaches an agent to pick and place them. They travel as one bundle, `@moga/kinetic-type`, beside `@moga/motion`.

| Tag                | What it draws                                                                                                   | Keyable             |
| ------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------- |
| `kinetic-line`     | one headline entering by `effect`: pop, slam, rise, blur-in, tracking or flip; a slow push while it holds       | `tracking`, `focus` |
| `type-writer`      | text typed with a person's rhythm, the caret hugging the last character; plain, in a search field or a terminal | `focus`             |
| `decode-text`      | a line resolving out of scrambled glyphs, each character locking with a flash; never jitters                    | `focus`             |
| `word-swap`        | a lead and trail that stay while one word rolls through the slot, the slot (or pill) following its width        | `index`, `focus`    |
| `keyword-captions` | short-video captions, each word popping in as it is said, `[keywords]` larger on a highlighter                  | `lift`              |

Units move in reading order: a word in Latin, a character in Chinese. Each leaves so it is gone at its element's end (or after `hold` seconds). `compositions/showcase.json` plays every effect, light and dark.

```
node scripts/official-package.ts kinetic-type [project…]     # pack out/packages/moga-kinetic-type-<v>.mogapkg, import it into each project
node scripts/official-package.ts kinetic-type --publish      # and publish it to MOGA Hub as MOGA (staff signed in)
node cli/moga.ts render showcase --project examples/kinetic-type
node cli/moga.ts ci --project examples/kinetic-type
```

Each folder keeps its own copy of `kinetic.ts` (the shared curves, reading time, text split and sizes), so it builds alone; keep the copies the same.
