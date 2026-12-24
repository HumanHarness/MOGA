# Motion components (@moga/motion)

Six project components that each carry a kind of motion graphic as one element: `title-card`, `lower-third`, `list-reveal`, `quote-card`, `end-card`, `subtitle-track`, with the `motion-cards` guide skill. They live in `examples/motion/` (filed in the library folder `motion`) and travel as the bundle `@moga/motion`.

## Sub-features

- Each draws its own choreography from `t`, its attrs and `ctx` (entrances staggered in reading order, reading-time holds, exits faster than entrances).
- The exit lands at the element's end (`ctx.duration`) unless `hold` is set.
- Keyable props (`x-m3e-animatable`): `active` (list), `highlight` (quote), `press` (end card), `lift` (subtitles), `tracking` (title), `focus` (all but subtitles).
- Render lint judges a component by what it draws (`layout/safe-area` on the union of its parts), so full-frame overlays pass.

## How to get to it (user POV)

Import the bundle (`hub_import @moga/motion`, or `import_package` of `out/packages/moga-motion-<v>.mogapkg`); the agent reads `motion-cards` and places one element per card. The person asks for changes in the feedback and history panel; the agent changes attrs and keys.

## Driving it with verify-moga

```
node scripts/motion-package.ts [project…]          # pack, and import into each project named
node cli/moga.ts look showcase --project examples/motion --from 12.5 --to 20 --grid 3x3
MOGA_JSON_STAGE=1 node cli/moga.ts ci --project examples/motion       # golden frames, light and dark
node --test test/motion-components.test.ts
```

A live check: import the bundle into a fresh project, `new_chat --engine deepseek`, ask for a title, a name strap with subtitles, a list and an end card, then `lint` and `look` what it built.

## Gotchas

- Each component folder keeps its own copy of `motion.ts` (a package builds alone); `motion-package.ts` and the test refuse copies that differ.
- `motion/dead-hold` (review) appears across a component's hold: lint cannot see the motion inside it.
- Node's fetch ignores `HTTPS_PROXY`: behind a proxy run the DeepSeek engine with `NODE_USE_ENV_PROXY=1`.
