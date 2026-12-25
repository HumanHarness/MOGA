# Expressions in the TSX subset: as much as After Effects' expressions, and checked

Status: **decided 2026-12-13 by VeReach; not built.** Part of MOGA 1.0
([what 1.0 takes](gpu-engine.md#moga-100-what-it-takes-desktop-and-web-phones-later), item 8). The syntax here is the
one the compiler implements; nobody adds another. The compiler and the stack machine are the wgpu work's
(`engine/format/src/format.rs`); keyframe-time functions (`loopOut`, a value at another time, `ease`) are the time-evaluation
work's (`engine/format/src/eval`), and the compiler calls them.

## Why

An agent animates by writing expressions, and today an expression is a number from `t`, `i` (a copy's index in a
`<Repeat>`), arithmetic, eleven pure functions and `size("id")`. That is less than After Effects' expressions, which
every motion designer knows, and the 70 example components being rewritten as TSX components need more (see tier 1).
The aim is everything AE's expressions do that keeps a frame a function of time, and more checking than AE has.

## The rule that does not move

A frame depends only on `t`, the element's parameters and the project's tokens ([gpu-engine](gpu-engine.md), point 6).
No mutable state across frames, no clock, no unseeded random number, no network, no file. What needs state across
frames is a Solver node (or, after 1.0, a sandboxed Wasm component, [tsx-format](tsx-format.md#open)). Everything below
keeps that rule, so any frame can be drawn alone, preview and export agree, and frames stay cacheable.

## Three things the design rests on

- **`value`: an expression on top of keyframes.** `x={{ keys: [...], expr: (value, t) => value + wiggle(2, 30) }}` (the
  exact spelling is the compiler's to settle, once, with this shape): the keyframes are the value a person drags, the
  expression changes it. Dragging edits the keyframes and leaves the expression alone, so an expression no longer
  makes a value impossible to drag. An expression without `value` stays as today: shown, not draggable.
- **Vectors are split per component when compiling.** `[x, y]` arithmetic, `length`, `normalize`, `dot`, `mix` on
  vectors and colours are typed statically and compiled into one scalar program per component; the stack machine
  keeps computing numbers only.
- **References and functions are resolved when compiling.** A dependency graph of (element id, parameter) nodes,
  evaluated in topological order; functions are inlined.

## References: one way to name another element

Decided 2026-12-13 by VeReach with the [graph view](graph-view.md). References come in four kinds, each with its
own reach:

| Written                                      | Reads                                                                             | Reaches                              |
| -------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------ |
| `in={ref("id")}`, `ref("id").out`            | a node's output (a picture, a path, points; `.prev` of a Solver)                  | nodes of the same layer only         |
| `prop("id", "x", t?)`, `size("id")`          | another layer's or node's parameter (a Null as a controller), at another time too | anything in the same composition     |
| `parent={ref("id")}`                         | another layer's transform, followed                                               | layers of the same composition       |
| `ref("music").level`, `ref("music").band(k)` | a sound's loudness and bands                                                      | audio layers of the same composition |

- **A picture never crosses layers**, except a track matte ([layers and nodes](#layers-and-nodes)). Several pictures put
  together are a composition. Reading another layer's picture as numbers (`sample`) comes after 1.0, at full
  resolution on the GPU: a reduced picture would defeat its point, and its edge cases (a layer not there at that time,
  layers sampling each other, preview and export at different sizes) need their own design.
- **Time is the composition's.** A reference reads what is shown at that moment of the composition: a video starting at
  2 s whose clip starts at 0 s is at its 1 s at the composition's 3 s, through its own speed. Outside a layer's time
  a parameter reads its value at the nearest end (first or last), keyframes and expressions alike.
- **`ref` and `prop` are not one function.** A parameter and an output may share a name (a text's `size`), and only a
  parameter has a value at another time. A reference inside a longer expression is a wire into that expression
  (`t => ref("music").level * 40 + 10`). Arithmetic stays an expression: the source never spells `sin(t * 2) * 40` as
  nodes that add and multiply.
- **Ids are string literals.** Never a variable, a parameter of a function of one's own, or a string put together, so
  the compiler and the graph find every wire without running anything, and renaming an id rewrites every reference to
  it in one edit.
- **Outputs are typed**: Number, Vec2, Color, Path, Points, Text, Image. Each kind of node declares its outputs in the
  compiler's table of kinds. A Path becomes an Image only through a fill or a stroke. A wrong type is a compile error
  that names what fits there.
- **Regions.** A layer, and inside it a `Repeat`, `Instances` or `Solver`, is a region: a picture reference from
  outside into it is a compile error, and `ref("sim").prev` (a Solver's last step) is read only inside that Solver.
- **Errors at compile time**: an unknown id (with the nearest ids), a wrong type, a reference past its reach, a cycle
  (with its path), and a value per element used where only a value per frame is allowed.
- **Audio drives values** (decided for 1.0): `level` (loudness, 0 to 1) and `band(k)` (one of a fixed set of frequency
  bands) are read from an analysis of the file made once, when it is imported, at the frame rate, so a value still
  depends only on `t` and frames stay cacheable (the analysis's hash is part of the key).

## Domains: how often an expression runs

The same syntax compiles to one of three things, by where it is written:

- **Per frame** `t => …`: once a frame, on the stack machine. Every tier below.
- **Per element** `(t, p) => …`: once per copy, unit or point, with `p.i` (index), `p.n` (how many), `p.u` (0 to 1
  along them), `p.id`, `p.x`, `p.y` and the point's own columns. Each text unit (tier 1) and each copy of a `<Repeat>`
  are this domain; `(t, p)` is the way to write it (built for `p.i`, `p.n` and `p.u` on a text's `unit*` values and in a `<Repeat>`'s copies, #1733; the rest of `p` comes with the nodes that have it); `(t, i) => …` on a `<Repeat>` and `(t, u, units) => …` on a text's units (PR 1110) stay as short forms for `p.i` and `p.n`, compiled through the same path. It compiles to a native loop over
  all of them on several threads (the stack machine was 4.6 times slower in the prototype), later to WGSL; the result
  does not depend on the order or the number of threads.
- **Field** `(t, p) => …`, where `p` is a point in space, evaluated where it is sampled: after 1.0, with the point-set
  type (it changes the format's version).

**Which to write** (the agent guide and lint say so): a small calculation per frame is an expression; one per point or
per pixel is a `(t, p)` function; points, shapes, pictures, fields, text and any step worth its own parameters are
elements.

**How many** (the owner: as many as the hardware allows). Starting targets, raised as they are met: per-element
expressions for 1,000,000 elements in 8 ms of CPU a frame on the Mac (all cores), and as many instanced copies drawn
at 30 fps at 1080p; `<Repeat>`'s ceiling of 100,000 copies rises to what that measures. Speed is tuned by hill
climbing on a fixed benchmark (`moga-play --report`, the same projects every run): change one thing, keep it only if
the frame time drops and the frames stay the same.

## What a file may not do

The subset only parses, it never runs, so every element and wire is found statically:

- One element is one layer or one node, with an id (lint adds a missing one).
- An effect is a child of what it changes, never a sibling wired to it ([layers and nodes](#layers-and-nodes)).
- `const` names, functions of one's own and `map` over written data (tiers 1 to 3) are inlined or unrolled when
  compiling; nothing else holds a value. A top-level `const` of a written value (keys, a `{ keys, loop }` object, a
  colour, a number) may be named by any attribute that takes it (`opacity={fade}`): it is read where it is written,
  so every element naming it shares one definition and a key edited on any of them is written back into the const,
  in the preview and when saved (`core/tsx-shared.ts`; `setAttr` writes a new written value into the const, a formula
  or a removal stays the element's own). A part that leaves the definition owns the keys: a split's second part, a
  packed layer, a saved preset, a copy pasted into another file (which takes none of the source's shared consts), a
  head trim, a held frame and a new speed write them out first. Only a `const` declaring that one name, without a type
  and with no comment inside its value, is shared; another form named by an attribute is refused (`shared-form`), as
  an editor could not write it back without touching the rest of the statement. The reader decides which statements
  these are (engine/format `parse::shared_form`, `TsxTop.shared`) and the editor takes them from it, so the two cannot
  read a form differently. A local name (a parameter, a component's
  `const`, a `map`'s index) hides the file's const of the same name, and lint fixes a shared value once (decided
  December 2026, #2035).
- No spread attributes, computed element names or `cond && <X />`: an element shown or not says so with `when={…}`
  (tier 1), so the switch is visible in the graph too.
- An expression is pure: it reads `t`, `p`, parameters and references only.

## Layers and nodes

Decided 2026-12-13 by VeReach, after the [prototype](https://claude.ai/artifact/SGF3iTnNSEa8nNeiaXr27V): a composition is
a stack of layers, as in After Effects; what changes a layer is written inside it, as a small graph of nodes.

- **A file is a composition.** Using another composition is importing its file and writing its tag as a layer; the
  compositions of a project form a graph without cycles (checked). A component is a composition that declares
  parameters (`<LowerThird name="…" />`).
- **The children of `<Composition>` are layers.** Their order in the source is the stacking order: later is drawn over
  earlier, as in HTML, SVG and MOGA's JSON. The timeline shows the last one in the top row, as After Effects and Figma
  do. There is no separate order number: dragging a layer in the timeline moves its block in the source. Ids are for
  references and renames only.
- **The tag is the layer's kind.** `<Video>`, `<Image>`, `<Text>`, `<Audio>`, `<Camera>`, `<Null>`, an imported
  composition, an adjustment (`<Grade>`, or any image effect at the top level), and the generic `<Layer>`. Not
  `<Layer type="video">`: the compiler looks up parameters, errors and completion by tag.
- **What has its own time is only ever a layer**, and every layer has one (format 2.0, #1815): `start` and
  `duration`, and its keyframes and expressions count from its start. Nodes have no time of their own and are
  evaluated in their layer's time (`time-on-node`). Several pictures put together are a composition (its own file), never one layer:
  four videos in a split screen are a composition imported as one layer, with effects on it.
- **Inside a layer, children are nodes**, and each node belongs to one stage of the layer's pipeline (below). The same
  tag is a layer at the top and a node inside a layer: its place says which (a `<Grade>` at the top is an adjustment
  layer, inside a video it is that video's grade).
- **The generic `<Layer>`** is After Effects' shape layer and more: shapes and text that move together (what the engine
  called `Group`, and this decision briefly `Transform`, until 2026-12-13; the converter renames it), particles,
  a shader that makes the whole picture. It holds no video, image or composition. In the timeline it is one row: opened,
  it shows its transform (its own keyframes) and its contents (its nodes, each opened to its parameters), never
  layers inside a layer. The inspector's Add menu offers every node a file can hold.
- **Nodes have typed inputs and outputs; the source's order is not the wiring.** Every node is one flat line inside
  its layer, with its own parameters (an `Ellipse`'s `w` is the ellipse's, edited when it is selected). Its inputs are
  written as references, `in={[ref("ring"), ref("bar")]}`: each one is a wire from that node's output to this input,
  and wires carry no values, as in Houdini, Fusion, Nuke and Blender. Nodes do not nest to wire; writing nodes one
  after another does not connect them either. An input is written above the node that takes it, so the file reads
  top to bottom and cannot loop. **Nothing is implicit** (decided 2026-12-13 by VeReach: no hidden node, wire or
  state, so what draws is always what is written and shown). A layer's vector nodes are drawn by a **`<Draw>`** node
  written in the layer, `in={[ref("badge"), ref("title")]}`: that order is the stacking order inside the layer, and
  Draw turns them into the layer's picture (it is where the vectors become pixels). Every effect names the picture it
  takes, `in={ref("draw")}`, and the layer's **`<Output>`** names what the layer puts into the composition; the
  layer's transform, matte and blend are shown on that box. A node that no node takes and Draw does not list is not
  drawn, and lint says so on its line, its row and its box. After Effects' shape layer has an implicit rule instead:
  Merge Paths and the Repeater take everything above them in their group
  ([Adobe](https://helpx.adobe.com/si/after-effects/how-to/draw-complex-shapes.html)); here what each node takes is
  written, not inferred, and the Studio writes the references itself when a node is added (the new node goes into
  Draw's list, visible in the code and the graph).

  ```tsx
  <Layer id="card">
    <Ellipse id="ring" w={64} />
    <Rect id="bar" w={30} />
    <Union id="badge" in={[ref('ring'), ref('bar')]} fill="#f5a524" x={-300} />
    <Draw id="draw" in={[ref('badge')]} />
    <Glow id="glow" in={ref('draw')} r={12} />
    <Output id="out" in={ref('glow')} />
  </Layer>
  ```

  Here `ring` and `bar` feed `badge`, Draw stacks `badge` alone and makes it a picture, `Glow` takes that picture,
  and Output puts the glowing picture into the composition. The engine's
  booleans, `Morph`, `Repeat`, `Row` and `Column` still take their children
  ([gpu-engine](gpu-engine.md)); the converter rewrites nested inputs to `in`, decided 2026-12-13 by VeReach.

  | Kind              | Nodes                                                                       | Inputs                                                                     | Output                                               |
  | ----------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------- |
  | Shape             | `Rect`, `Ellipse`, `Polygon`, `Star`, `Path`                                | parameters only                                                            | Path; with `fill` or `stroke`, Vector                |
  | Text              | `Text`                                                                      | parameters (per-unit animation included)                                   | Vector                                               |
  | Boolean           | `Union`, `Intersect`, `Xor`                                                 | `in`: Paths, any number, unordered                                         | Path                                                 |
  |                   | `Subtract`                                                                  | `in`: Paths, ordered: the first minus the rest                             | Path                                                 |
  | Path operation    | `Morph` (two Paths), trimming (one Path)                                    | `in`: Paths                                                                | Path                                                 |
  | Copies and layout | `Repeat`, `Row`, `Column`                                                   | `in`: Vectors, any number                                                  | Vector                                               |
  | Particles         | `Emitter`; `Solver`; `Instances`                                            | none; `in`: Points (and its `.prev`); `in`: Points, `of`: a Vector to copy | Points; Points; Vector                               |
  | Draw              | `Draw`: the layer's contents, made a picture                                | `in`: Vectors, ordered (stacking)                                          | Pixel                                                |
  | Output            | `Output`: what the layer puts into the composition                          | `in`: one Pixel                                                            | the layer (transform, matte, blend on it)            |
  | Pixel source      | `Video`, `Image`, an imported composition (as layers); a `Shader` generator | none                                                                       | Pixel                                                |
  | Image effect      | `Grade`, `Blur`, `Glow`, `Shadow`, `Shader` filter                          | `in`: one Pixel; side inputs by reference (`Displace`'s `map`)             | Pixel                                                |
  | Sound             | `Audio`                                                                     | none                                                                       | Sound; Numbers (`level`, `band(k)`)                  |
  | Control           | `Null`, `Camera`                                                            | none                                                                       | Numbers (their parameters, read by `prop`, `parent`) |

  A Path that reaches Draw without a fill or stroke draws nothing and is refused; a Path's fill and stroke are its own
  parameters, so the graph shows them on its box, not as nodes of their own.

- **What each layer is at first: its initial state.** Every layer starts as one of:

  | Initial state | Layers                                                                                        | What it is before any node                      |
  | ------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------- |
  | **Vector**    | `Text`, `Layer` (shapes, paths, path operations, particles drawn as instanced shapes)         | outlines and fills, sharp at any size           |
  | **Pixel**     | `Video`, `Image`, an imported composition; a `Layer` whose first node is a `Shader` generator | a picture of a fixed size (a composition's own) |
  | **Sound**     | `Audio`                                                                                       | samples; no picture                             |
  | **None**      | `Camera`, `Null`, an adjustment                                                               | controls: they change other layers              |

- **Every layer goes through the same stages, in this order** (the order is fixed; the source only says what is in
  each):

  | Stage                   | What happens                                                                                                   | Nodes allowed                                                                                                                                    |
  | ----------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
  | 1. Vector               | shapes and text are built; booleans, copies and layout combine the inputs they name                            | shapes, `Path`, `Text` units, `Union`/`Subtract`/`Intersect`/`Xor`, `Morph`, `Repeat`, `Row`, `Column`, trimming, `Emitter`/`Solver`/`Instances` |
  | 2. Draw                 | Draw stacks the vectors it lists and makes them pixels, at the size they will be shown, so scaling stays sharp | `Draw`, written once, after the last vector node                                                                                                 |
  | 3. Pixel                | the layer's own vector `mask`, then image effects, each on its `in`                                            | `Grade`, `Blur`, `Glow`, `Shadow`, `Shader` filter, `Displace`, a `Shader` generator drawn over                                                  |
  | 4. Transform            | position, scale, rotation, opacity, `parent`, depth                                                            | `Output`: the layer's own values                                                                                                                 |
  | 5. Matte                | the track matte (`matte={ref(…)}`), in the composition's space                                                 | none: the layer's own parameter                                                                                                                  |
  | 6. Into the composition | blended in stacking order (`blend`); adjustments act on what is under them here                                | none                                                                                                                                             |

  Each stage's input is written: an effect in a `<Video id="clip">` takes `in={ref("clip")}`, the first effect of a
  `Layer` takes `in={ref("draw")}`, and a layer that holds any node ends with `<Output in={ref(…)} />`. A layer with no
  nodes (a bare `<Video>`) is its own picture. A vector layer runs all six; a pixel layer starts at stage 3; a sound layer runs none (its fades and filters come
  later); a control layer has none. An imported composition in a shared depth space (`space: "shared"`) is not pixel:
  its layers join the outer stack, so it takes no effects, as After Effects' collapsed layers do.

- **Lint refuses a node in the wrong stage**, saying where it goes:
  - `<Video><Union>…</Union></Video>`: "a path operation is a vector node; a video starts as pixels. Put the shapes in a
    `<Layer>`."
  - `<Layer><Glow /><Rect /></Layer>`: "shapes come before effects: the layer is rasterized after its last shape. Move
    `Glow` after `Rect`."
  - a bare `<Path>` with no fill or stroke as the last vector node: "nothing is drawn: give it a stroke or a fill".
  - `<Layer><Video /></Layer>`: "a video is a layer of its own; several pictures together are a composition".
  - `<Intro space="shared"><Blur /></Intro>`: "a composition in a shared depth space takes no effects; drop `space` to
    give it a picture of its own".

- **In the graph view** the stages are not drawn: boxes go wherever the person puts them, and the stages hold through
  the ports' types (nothing takes a Pixel back into a vector port; Draw is the one box that turns Vector into
  Pixel). A [node section](graph-view.md#node-sections) names related boxes in TSX. The graph file stores their layout.
  Decided 2026-12-13 by VeReach, replacing stage bands the same day.
- **Effects on a whole composition.** Per use: nest them under its tag (`<Intro><Blur /></Intro>`), as on a video.
  Every time it is used: an effect at the top of its own file, above every layer, is an adjustment over everything
  below it, as After Effects' adjustment layer is. No separate output node is needed.
- **Where an adjustment applies**: everything under it, or with `to={[ref("a"), ref("b")]}` only the layers named,
  wherever they are (freer than After Effects).
- **A layer group is a timeline folder.** A `<Group>` folds rows and can contain other layer groups. Its member
  layers keep their stacking order and time. Its [bar](timeline.md#group-layer) runs from the earliest start to the latest end.
  Transforms, effects, clipping and time belong to the layers or a nested composition.
  A project written before format 3.0 is moved once (`core/tsx-folders.ts`,
  [#1847](https://github.com/HumanHarness/MOGA/issues/1847)), drawing the same frames, nested camera bounds included
  ([#2016](https://github.com/HumanHarness/MOGA/issues/2016)). What a group placed, faded, blended, clipped or timed
  becomes, in this order: attributes of its one child, where they mean the same there; a `<Layer>`, when it holds only
  shapes and text; else a [part](tsx-format.md#language) of the file and one instance of it. A group's mask becomes a
  matte.
- **The eye is `show={false}`**: computed, not put in the picture.
- **Mattes.** A layer's own vector mask (`mask`) is applied before its effects; its track matte (`matte={ref("logo")}`,
  any other layer of the same composition) after its effects and transform, in the composition's space, as in After
  Effects. `matteMode` reads the source's alpha (the default), its light (`luma`) or where it is not drawn (`inverse`).
  `ref` names the nearest layer of its id: in the same folder, then outward. A source that is `off` still mattes; one outside its time lets nothing through. Connecting a matte in the Studio turns
  off its source's eye. This is the one reference to another layer's
  picture.
- **An effect's side input is a reference** (`<Displace map={ref("grain")} />`, `grain` a node above it): the node
  it names is fed to it, never drawn alone.
- **Three views of one source**: the timeline (layers and time), the inspector (the selected layer's parameters,
  contents and effects), the [graph view](graph-view.md) (each layer's own graph).

## When a reference breaks: the rest still draws

A broken reference never stops a whole composition from drawing. What can be degraded is, per attribute or element;
the value it falls back to depends on the source alone, so every device, the preview and the export draw the same.

| What                                                                                   | What is drawn                                                                                                                                       | Code                                                           |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| A reference to an id that is gone, of the wrong type, or into a region                 | that attribute takes its kind's default; the element is marked; everything else draws                                                               | `unknown-ref` (with the nearest ids), `ref-type`, `ref-region` |
| A cycle                                                                                | every attribute on it takes its default; the error names the whole cycle                                                                            | `cycle`                                                        |
| One expression that does not compile                                                   | that attribute only                                                                                                                                 | its own code                                                   |
| A media file or an imported file missing, a component tag unknown                      | a placeholder box                                                                                                                                   | `missing-file`, `unknown-component`                            |
| A file that does not parse, a format version it does not know, no composition exported | the whole file fails; the preview keeps its last good compile, and live sync holds the file until it parses ([tsx-format](tsx-format.md#recommend)) | `parse`, `version`, `no-export`                                |

- The default, never "the last value it had": that would differ between devices and between preview and export. The
  last good compile is kept only for a file that does not parse, and only in the preview.
- Exporting with a degraded attribute asks first; a file that fails whole is not exported.
- A reference left dangling by a sync merge is handled the same way: the merge never fails (it works on the tree, not
  on what references mean), the compiler degrades, the person is told.
- Deleting an element in the Studio cuts every reference to it and gives each input the value it had at the playhead
  ([graph view](graph-view.md)).
- Checked: no edit or sync makes the compiler or the renderer panic, and every dangling reference has exactly one
  diagnostic ([tsx-format](tsx-format.md#checked)).

## Tier 1: needed for the component rewrite and most AE use (first)

| What                          | Written                                                                                                                                                       | Notes                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conditions                    | `a > b`, `===`, `&&`, `\|\|`, `!`, `c ? a : b`                                                                                                                | a `select` instruction; booleans are a type                                                                                                                                                                                                                                                                                                                                       |
| Local names                   | `(t) => { const k = clamp(t / 0.4, 0, 1); return k * k; }`                                                                                                    | `const` only (no reassignment), a block of `const`s and one `return`; slots in the stack machine                                                                                                                                                                                                                                                                                  |
| Keyframes under an expression | `value` as above                                                                                                                                              | drag edits the keys                                                                                                                                                                                                                                                                                                                                                               |
| Noise                         | `noise(x, seed)`, `noise(x, y, seed)`, `wiggle(freq, amp, seed?)`, `hash(p.id, seed)`                                                                         | seeded, smooth (`hash` is not smooth: a number in [0, 1) per key, for a copy's own random value, by id and never by index); the seed defaults to a hash of the element's id and parameter, so two wiggles differ without a seed and stay the same every run; today `hash(a, b)` takes two integers and `seeded(seed, n)` gives mulberry32's draw n, the motion packs' own numbers |
| Loops of keyframes            | `loopOut("cycle" \| "pingpong" \| "offset" \| "continue")`, `loopIn(...)`                                                                                     | time-evaluation work (`eval::keys`)                                                                                                                                                                                                                                                                                                                                               |
| A value at another time       | `valueAt(t - 0.2)` of the same parameter's keyframes                                                                                                          | its keyframes only, never its own expression at another time (that is state)                                                                                                                                                                                                                                                                                                      |
| Easing by name                | `ease("out(4)", s)`, `ease(token("spring.bouncy"), s)`                                                                                                        | the curve names `eval::keys` already reads, and CSS `cubic-bezier(x1, y1, x2, y2)`; `s` in [0, 1]                                                                                                                                                                                                                                                                                 |
| Easing over seconds           | `ease("out(4)", t - 0.2, 0.8)`                                                                                                                                | seconds into a move and how long it takes, as the stage's `ctx.ease(ease, s, dur)`: a curve over its duration, a spring token over the time it takes to settle (its third argument is not read)                                                                                                                                                                                   |
| Tokens                        | `token("shape.corner.large")` (16), `token("motion.duration.medium-2")` (0.3), `token("typescale.body-large.fontSize")`                                       | a token that is one number (px, seconds, a number), with or without `md.sys.`, read when compiling. A colour is written as one (`fill="{md.sys.color.primary}"`), so it follows the theme; a spring or easing token goes to `ease`                                                                                                                                                |
| The element's own time        | `duration` (seconds), `start`                                                                                                                                 | the clip or instance it is in; a component times its exit with `t > duration - 0.4`                                                                                                                                                                                                                                                                                               |
| A string parameter            | `len(title)`, `empty(kicker)`, `cjk(title)`, `words(title)`, `unitsOf(title)`, `side === "right"`                                                             | numbers and booleans from a string parameter (characters, empty, has Chinese, Japanese or Korean, its words, the units `split="auto"` makes, is it this text); strings themselves are not computed with                                                                                                                                                                           |
| A list parameter              | `items.length`, `sum(items, (item, j) => j < i ? words(item) : 0)`, a child `{items.map((item, i) => <Row id="row" …/>)}`                                     | a component's `type: "list"` of strings; `map` copies its one element for each item (ids get `-i`), `sum` adds a value up over the items, unrolled when an instance fills the list in; `size("row")` in a sum reads copy j; `num(values[i])`, `num(pos, 1)` and `has(item, "click")` read numbers and text from an item                                                           |
| A component's own numbers     | `export default function Arrow() { const len = hypot(tx, ty); return <Path … />; }`                                                                           | each `const` before the return is a number from the parameters (and `t`), for any value below to name; `atan2`, `hypot`, `round`, `ceil`, `tan` and `sign` are there for shapes worked out from them                                                                                                                                                                              |
| Path data worked out          | ``d={`M0,0 Q${cx},${cy} ${tx},${ty}`}``                                                                                                                       | a template whose numbers are expressions, read as path data each frame (to a thousandth); the text around them must be path data                                                                                                                                                                                                                                                  |
| A run of a text               | `spanOf("line", "word").x` (y, w, h), `spanOf("line", word)`, `spanOf("line", marks, i)`                                                                      | the run's box on the line it starts on, from the text box's top left, as a browser's `offsetLeft` … of an inline span; with a list, item i after each item before it; 0 when the text has no such run                                                                                                                                                                             |
| A colour picked               | `fill={level === "error" ? "#e53935" : accent}`, `fill={(t) => (t < 1 ? "#fff" : accent)}`                                                                    | each side a colour, a token or a colour parameter (and may be another choice); picked once in the instance when the condition does not move, else each frame                                                                                                                                                                                                                      |
| Drawn or not                  | `when={!empty(kicker)}` on any element                                                                                                                        | false: not drawn and not laid out (its gap goes too); may depend on `t`                                                                                                                                                                                                                                                                                                           |
| Each unit of a text           | in `unitY`, `unitOpacity`, `unitScale`, `unitBlur`: `(t, p) => ease("out(3)", clamp((t - p.i * 0.05) / 0.3, 0, 1))` (or the built short form `(t, u, units)`) | the per-element domain above: `p.i` is the unit's index, `p.n` how many there are and `p.u` its place from 0 to 1; `split="auto"` splits Chinese, Japanese and Korean by character and other text by word (`"chars"`, `"words"` as today); `stagger` stays as the short form; `unitMask` shows each unit only inside its line's box, so it rises out of a mask                    |

## Tier 2: what makes it more than AE (next)

- **Vectors and colours** as above.
- **Another element's parameter and outputs** ([references](#references-one-way-to-name-another-element)): `ref("id")`, `ref("id").out` and `prop("card", "x")`, `prop("card", "opacity", t - 0.1)` (its value, at another time
  too). `size("id")` joins the same graph. Until then it lays out on demand: an element not laid out yet this frame
  (a plate drawn under the row it backs) is laid out when it is read, from the containers being drawn, and inside a
  component it names the instance's own element.
  - **Where an element is** is built first, for cameras ([camera](camera.md), point 4a): `positionOf("id").x` (y, z), its
    centre in its container carried by its parents, and `depthOf("id")`, its distance ahead of the eye of the camera
    filming there along its view axis, both this frame. They are found in the nearest container being drawn that holds
    the id; an unknown id is `unknown-ref`, and an element placed through measures by where it is itself is
    `measure-cycle`, naming the loop (a camera's focus, zoom and blur may read depths; where it stands and looks may
    not read a depth).
  - **Cycles** are compile errors that name the path (`card.x → title.y → card.x`). A parameter reading itself at
    another time through another element is a cycle too.
  - **Cache keys** carry the dependencies: a segment's hash includes the content of every node it reads, or a change
    elsewhere would leave a stale frame.
  - **Renames**: references are by element id, which is stable (sync's birth stamps, [tsx-format](tsx-format.md#recommend));
    a reference to an id that is gone is a lint error with the nearest ids.
- **Functions of one's own**: `const bounce = (s) => ...` at the top of a file, pure, typed from use, inlined where
  called. No recursion (a cycle in the same graph).

## Tier 3 (last)

- **Mapping literal data**: `const items = [{ label: "A", x: 0 }, ...]` at the top, and `{items.map((d) => <Text id="item" text={d.label} x={d.x} />)}`
  in the tree. Only over an array written in the file, so it unrolls when compiling into a `<Repeat>` with `d` read by
  `i`. Each copy's id is the template's with its index (`item-0`, `item-1`…), or `d.id` when the data has one. Dragging a parameter written
  `d.x` on one copy writes `items[i].x`; other parameters of a copy are not draggable (edit the template). In sync the
  whole `map` is one value until it is unrolled in the tree (later).

## What it changes

- **Compiler**: static types (number, boolean, vector 2/3, colour, string parameter), `const` slots, inlining, the
  dependency graph and its order, cycle errors. Every error has a file, line, column and code, as today.
- **Stack machine**: `select`, comparisons, slot load and store; still scalar.
- **Cache**: `uses_t` follows the graph (a value reading one that moves moves too); `noise` and `wiggle` are seeded, so
  cacheable; keys include tokens and dependencies.
- **Checks**: name resolution, types, argument counts, cycles; `Date`, `Math.random`, `fetch` and the like refused as
  unsupported syntax (as today). There are no loops (`map` only over a written array), so an expression ends; a
  ceiling on instructions after inlining (10 000) keeps one from being huge.
- **Writing back a drag**: literals and keyframes only, as today, plus the keyframes under `value` and a data field in
  tier 3.
- **Sync**: an expression is one attribute's value in the tree; two copies changing one expression at once keep the
  later one ([tsx-format](tsx-format.md#recommend)).

## Who does what

- **wgpu work** (`engine/format/src/format.rs`): the syntax, types, graph, stack machine, `when`, per-unit `u`, `token`,
  `len`/`empty`/`cjk`, `prop`, functions, `map`.
- **Time evaluation** (`engine/format/src/eval`): `loopIn`/`loopOut`, `valueAt`, `ease(name, s)` with the curve names it owns,
  `value` under an expression, `duration` and `start` of a clip.
- Each tier lands with examples in `engine/fixture/source/` and its errors in the format's error page, and passes
  `test/tsx-tree.test.ts` (the sync tree is unchanged by any of it: expressions are attribute source).

## Component switches and layout targets

Declare a fixed switch with `visible: { type: 'boolean', default: true }`. An explicit
`visible={false}` wins over the default. Without a default a switch starts off. Use it in
`when={visible}` or a numeric conditional such as `w={visible ? 40 : 10}`. Studio shows a switch for
a written boolean. It has no keys. Animate a number when a transition needs intermediate values.

Declare `slotOf: { type: 'layout' }` to let each caller choose a measured element with
`slotOf={ref("seat")}`. Inside the component, `size(slotOf).x` and `.y` are the target's layout
coordinates, and `.w` and `.h` its size. These are the same measurements as a literal size call
in the caller. Omission yields zero for all four. A bound target must have a unique id in the
calling composition. The compiler checks the reference and cycles before drawing. No strings
are evaluated. The composition graph connects the owning layer to the reader and identifies
the child on the selected wire. Renaming the target with edit_tsx follows the direct binding.
