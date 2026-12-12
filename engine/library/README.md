# The engine's component library

Each official component the engine draws itself is a TSX component here, `<pack>/<tag>.tsx`, written in the format
`engine/src/format.rs` compiles ([tsx-expressions](../../docs/decisions/tsx-expressions.md)). `m3e/` holds M3
Expressive's shapes; `motion/` is the reference port of `@moga/motion` (`examples/motion/components`); `callouts/` and
`data-motion/` port `@moga/callouts` and `@moga/data-motion` as far as the format allows (what waits for what is listed
in each pack's section below).

## Porting a component

1. Read the stage's `component.ts` and `schema.json`. Each prop becomes a parameter (`number`, `string` or `color`); a
   boolean is a number, 1 or 0. A prop whose name a group already takes (`start`) is renamed (`delay`), and
   `renamed` in `engine/convert.ts` says so. A prop named by a role (`accent: "primary"`) is passed as what it means
   (`valued` there: `{md.sys.color.primary}`).
2. Lay it out with `<Column>`, `<Row>` and `<Group>`, at 1080p (1em = 1px), centred where the instance is placed. A
   component the stage lays out in its element's box (a chart sized by `ctx.width` and `ctx.height`) declares `width`
   and `height` parameters: the converter passes the element's box and does not scale it. CSS
   margins are spacer `<Rect w={0} h={…}>`s; `when={!empty(kicker)}` drops a part and its gap. A plate behind a row
   reads the row's size with `size("row").w`, drawn before it.
3. Time it as `renderAt` does: `ease("out(4)", t - at, 0.8)` is `ctx.ease(REVEAL, t - at)`, a spring token as long as
   it settles; `duration` is the instance's. Each expression repeats the timeline it needs (`const`s), until a
   component can share functions (expression tier 2).
4. Text that rises out of its mask word by word is `split="auto" unitMask unitY=… unitOpacity=…`; `lineHeight`,
   `letterSpacing` (em), `balance`, `mark`/`markColor`/`markProgress` follow the CSS. `font="flex"` is Google Sans
   Flex. CSS `line-height: normal` for it is about 1.27.
5. Convert an example that uses it and compare it with the stage, frame by frame:

   ```sh
   node engine/convert.ts examples/motion showcase --out /tmp/conv/motion
   node engine/compare.ts examples/motion showcase --frames 30,60,90 --source /tmp/conv/motion/showcase.tsx --out /tmp/cmp
   ```

   The converter writes a component whose tag has a file here as an instance of it. Fades read a few dB lower than
   still frames: the engine blends in linear light.

A component made of a list becomes several elements, each on screen for its own time: `subtitle-track` is one
`subtitle-line.tsx` instance a line, written by the converter (`subtitleTrack`). A prop that is a list of what one
element draws is a `list` parameter (`items: { type: 'list', default: ['a', 'b'] }`, given as `items={['…']}`):
`{items.map((item, i) => <Row id="row" …/>)}` draws its template once for each item (ids `row-0`, `row-1`, …, and a
`size('row')` inside the template reads its own copy), `items.length` counts them, and `sum(items, (item, j) => …)`
adds up a value over them, its `size('row')` reading copy j (`list-reveal`'s times and pill). A colour that differs by theme is
written `light-dark(a, b)`.

## What waits

- `callouts/`: `chapter-card`, `hub-spokes`. `marker-text` waits for a text's marked runs to be measured (several
  marks, and where each falls once the line wraps); `arrow-note` for a path drawn from expressions (a curve between two
  points that move); `step-flow` for reading one list's item by another's index (its steps' titles and notes).
- `data-motion/`: `ring-stat`, `unit-grid`, `count-up` (numbers to two places: `digits` is a literal). `bar-chart`,
  `line-chart` and `dumbbell-chart` wait for numbers read from a list's items.
- Every pack's stage CSS sets `font-variant-numeric: tabular-nums`, which in Google Sans Flex changes letters' widths
  too; until `<Text>` takes it, text set in these packs reads a little narrower than the stage's.
