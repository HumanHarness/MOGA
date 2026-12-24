# Kinetic type (@moga/kinetic-type)

Five project components that each carry a kind of moving type as one element: `kinetic-line` (effects `pop`, `slam`, `rise`, `blur-in`, `tracking`, `flip`), `type-writer` (`plain`, `field`, `terminal`), `decode-text`, `word-swap` and `keyword-captions`, with the `kinetic-type` guide skill. They live in `examples/kinetic-type/` (filed in the library folder `kinetic-type`) and travel as the bundle `@moga/kinetic-type`.

## Sub-features

- Units move in reading order: a word in Latin, a character in Chinese (`unitsOf`), and join back into exactly the text given: no space is added or lost.
- Every character or word has its place from the first frame, so a line never shifts while it types, decodes, swaps or fills.
- The typewriter's caret is a zero-width mark right after the last typed character; a typed character shows at half strength at once (never a gap before the caret).
- The exit lands at the element's end (`ctx.duration`) unless `hold` is set.
- Keyable props (`x-m3e-animatable`): `index` (word swap), `lift` (captions), `tracking` (kinetic line), `focus` (all but captions).

## How to get to it (user POV)

Import the bundle (`hub_import @moga/kinetic-type`, or `import_package` of `out/packages/moga-kinetic-type-<v>.mogapkg`); the agent reads `kinetic-type` and places one element per headline, typed line or caption track.

## Driving it with verify-moga

```
node scripts/official-package.ts kinetic-type [project…]       # pack, and import into each project named
node cli/moga.ts look showcase --project examples/kinetic-type --from 32 --to 38 --grid 3x3
MOGA_JSON_STAGE=1 node cli/moga.ts ci --project examples/kinetic-type             # golden frames, light and dark
node --test test/kinetic-type.test.ts
```

## Gotchas

- Each component folder keeps its own copy of `kinetic.ts` (a package builds alone); `official-package.ts` and the test refuse copies that differ.
- `motion/dead-hold` (review) appears across a component's hold: lint cannot see the motion inside it.
