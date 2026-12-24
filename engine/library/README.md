# The engine's component library

Each official component the engine draws itself is a TSX component here, `<pack>/<tag>.tsx`, written in the format
`engine/format/src/format.rs` compiles ([tsx-expressions](../../docs/decisions/tsx-expressions.md)). `m3e/` holds M3
Expressive's shapes; `motion/` is the reference port of `@moga/motion` (`examples/motion/components`); `callouts/`,
`data-motion/`, `product-ui/` and `footage/` port `@moga/callouts`, `@moga/data-motion`, `@moga/product-ui` and
`@moga/footage` as far as the format allows (what each holds is listed under Ported packs).
`industrial-ui/` is `@moga/industrial-ui` (`examples/industrial-ui/components`), written by the scripts in its
`generate/` (`node engine/library/industrial-ui/generate/<name>.ts`): its parts repeat (digits, bars, two layouts of the
same words), so edit the generator, not the `.tsx`. It brings its own face, Saira, in `fonts.css`.
A component's `<Group>`s are folders. What one would place, fade, clip or time is a part of the component, in the folder
of its name (`callouts/chapter-card/stage.tsx`), which no list of components shows. The scripts in `generate/` write
through `write.ts` (`writeComponents`), which puts each part in its file, so a script may lay its elements out in
placing groups.
`shaders/` holds the shader presets: each file a filter of a layer (a component whose one element is a `<Shader>`
reading `uIn`), imported where it is used and placed after the layer's `<Draw>` with `in={ref('draw')}`; an agent
writes its own the same way. `engine/fixture/source/shaders.tsx` shows each.
`footage/` is `@moga/footage`'s `footage-shot`, written by `footage/generate/footage-shot.ts` from the stage's own
shaders (one `<Shader>` a shot): edit the shaders in `examples/footage/components/footage-shot` and run it again.

## Porting a component

1. Read the stage's `component.ts` and `schema.json`. Each prop becomes a parameter (`number`, `string` or `color`); a
   boolean is a number, 1 or 0. A prop whose name a group already takes (`start`) is renamed (`delay`), and
   `renamed` in `engine/convert.ts` says so. A prop named by a role (`accent: "primary"`) is passed as what it means
   (`valued` there: `{md.sys.color.primary}`).
2. Lay it out with `<Column>`, `<Row>`, `<Layer>` and parts, at 1080p (1em = 1px), centred where the instance is placed. A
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

A pack whose colours come from string props (industrial-ui's `accent`, `paper`, `theme`) gets them from the converter
as colour parameters, worked out with the pack's own palette (`industrialColours` in `engine/convert.ts`), since a TSX
colour cannot yet be chosen by a string parameter. The converter also hands such a pack what its stage component reads
from `ctx`: its box (`boxW`, `boxH`, for a component anchored at a corner, never scaled by it), the film's frame rate
(`rate`) and a picture's own size (`imageW`, `imageH`), and turns a prop written as one string into the list the TSX
takes (`industrialLists`).

## Ported packs

- `callouts/`: `chapter-card`, `hub-spokes`, `arrow-note`, `marker-text`, `step-flow`.
- `data-motion/`: `ring-stat`, `unit-grid`, `count-up`, `bar-chart`, `dumbbell-chart`, `line-chart`. A chart's data is one string on
  the stage; the converter splits it into lists of labels and values and works out what the stage computes from them
  (`chartRows` in `engine/convert.ts`).
- `product-ui/`: `spot-light`, `toast-note`, `callout-note`, `phone-frame`, `laptop-frame`, `browser-frame`,
  `cursor-click`, and `device-3d`, a web page layer (`pages/device-3d.html`, three.js) written by
  `generate/device-3d.ts`.
- `footage/`: `footage-shot`, its six shots as the stage's GLSL in `<Shader>`s. Their hashes are `fract(sin(x) * k)`
  of large x, which GPUs round differently, so leaf-shadows, water-caustics and bokeh-night scatter their leaves,
  ripples and lights elsewhere than the stage's WebGL does (glass-blobs, chrome-rings and paper-light match).
- `transitions/`: `wipe-panels`, `light-sweep`, `whip-blur`, `tile-dissolve`, `shape-reveal`, `ink-reveal`. The stage's
  backdrop filters are `<Grade>`s holding the shape they grade, in a part that is not clipped (a clipped one is drawn
  on its own, so a grade inside it sees nothing behind). `shape-reveal` and `ink-reveal` are written by their
  `generate/` scripts (the shapes' outlines from the stage's `radiusAt`; the drops as uniform arrays). Motion blur is the
  engine's 180° shutter, since `motionBlur` takes a fixed number.
- `components/`: `nav-pill`, `stagger-list`, `stat-tile`, and `shape-beat` and `expressive-shape`, written by
  `components/generate/shapes.ts` from the stage's `shapes.ts` (a shape sequence is baked into a `<Morph>`, since a path
  cannot be chosen by a string).
- `m3e-ui/`: the M3 Expressive code layers of `packages/m3e` (`button`, `icon-button`, `chip`, `list`,
  `loading-indicator`, `shape`, `text-field`) and the Lucide `icon` they draw, all written by `m3e-ui/generate/m3e-ui.ts`
  from the stage's tables and icons. A string attribute of an instance is written as a literal, so a layer hands
  `<Icon>` the icon's number (`index`) worked out from its own parameter, not the name. Their states below 0 play on
  the layer's own clock, so each previews as a short demo.
- The stage CSS of these packs sets `font-variant-numeric: tabular-nums`, so their texts are `tabular`; the stage
  measures text for layout on a canvas, without letter spacing or tabular figures, and the ports measure hidden copies
  set the same way.

## Shipping a pack

`node scripts/official-package.ts <pack>` packs `engine/library/<pack>/` (its `generate/` left out) as the source
package `@moga/<pack>` 2.0.0 (`ops/source-packages.ts`) into `out/packages/`; `--publish` sends it to MOGA Hub as MOGA,
and each project named gets it in `packages/@moga/<pack>/`. `--stage` packs the 0.x bundle from `examples/<pack>`.
Until compositions import these files by name, the converter draws a project component with its port only when the
component is the pack's own (imported from `@moga/<pack>`, or the example's very files: `libraryFile` in
`engine/convert.ts`).
