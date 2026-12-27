# Nodes: values, operations, lint and checks

Every node a layer can hold, every kind of value a node or a layer has, every operation that changes them (from the
timeline, the parameter panel, the graph view, or an agent writing TSX), the errors that stop a layer from drawing, and
the states of the panels that show them. It is the catalogue the monkey and TLC check, as the
[timeline](https://github.com/HumanHarness/MOGA/blob/feat/timeline/docs/decisions/timeline.md) is for clips and
keyframes. The model is [layers and nodes](tsx-expressions.md#layers-and-nodes); the graph is the
[graph view](graph-view.md). Terms are in [GLOSSARY.md](../../GLOSSARY.md).

_Proposed 2026-12-13. The layout is decided (VeReach, 2026-12-13): both A and B of the
[interaction mock-up](https://claude.ai/artifact/QVhkEfwoKS6LxXR7eW4k23), switched in Settings. A (the default) keeps
values in the preview's tab column, as the Studio has them now; B adds a properties panel of its own, a column from
top to bottom, and the tab column keeps only its tabs and the layer list. In both, the graph view is a panel of its
own beside the timeline, and the TSX is a read-only panel whose lines pick what they write (and the pick shows its
lines). The graph draws no stage bands; a person may draw frames around boxes. The rest is proposed._

## 1. Where a value lives

<a id="one-source"></a>

Every value is written in one place in the TSX, and every view that shows it edits that one place:

- **A layer's own values** (its transform: `x`, `y`, `scale`, `rotate`, `opacity`, `blend`; a text layer's `text`,
  `size`, `fill`; a sound's `volume`; an adjustment's values) are attributes of the layer's tag. The timeline shows them
  under 变换 (or the layer's own section), the parameter panel under the same heading, and the graph view on the layer's
  last box (变换 · 输出) and, for a text, image, video or sound layer, on its source box. One value, three places to
  change it.
- **A node's values** are attributes of the node's tag. A shape's `x` and `y` are its own, measured from the layer's
  origin; they never stand for the layer's position.
- **Wiring** is a node's `in` (and `of`, `map`) attribute: `in={[ref("ring"), ref("bar")]}`. A wire is a reference;
  it carries no value.
- **Where a box sits in the graph view** is in `compositions/<name>.graph.json` and nowhere else: moving a box never
  changes the TSX or a frame.

A value with keyframes takes a change at the playhead as a keyframe there (a new one where there is none), wherever the
change is made: the timeline, the parameter panel, a node's box, the frame's transform box, or `set_param` from an agent.

## 2. Kinds of value

<a id="value-kinds"></a>

Each attribute is of one kind. The kind decides the widget, whether it takes keyframes or an expression, and the
operations that can change it.

| Kind      | Written                            | Keyframes                   | Expression `(t) =>`                                                                              | Widget                                       | Operations                                                         |
| --------- | ---------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------ |
| Number    | `rotate={12}`                      | yes, interpolated           | yes                                                                                              | scrub field (drag, Shift ×10, click to type) | `set_param`, keyframe operations, `set_expression`                 |
| Integer   | `count={8}`                        | yes, rounded per frame      | yes                                                                                              | scrub field, whole steps                     | as Number                                                          |
| Pair      | `x={0} y={0}`, `w={84} h={84}`     | yes, each half its own list | yes, each half                                                                                   | two scrub fields                             | as Number, per half                                                |
| Colour    | `fill="#f5a524"`, a token          | yes, interpolated in OKLab  | yes: a colour, token, `hsl()`, `oklch()`, `rgb()`, `mix(a, b, k)` (OKLab) or `c ? a : b` (#1732) | swatch, hex, tokens                          | as Number                                                          |
| Optional  | `fill` left out (a path, no fill)  | only while set              | no                                                                                               | swatch with 无填充 / ＋填充                  | `set_param { value: null }` removes it; it must not have keyframes |
| Text      | `text="新品发布"`                  | yes, held (no in-between)   | yes                                                                                              | text field                                   | as Number; eases are always hold                                   |
| Choice    | `blend="add"`                      | no                          | no                                                                                               | select                                       | `set_param`                                                        |
| Switch    | `show={false}`                     | no                          | no                                                                                               | eye, switch                                  | `set_layers`, `set_param`                                          |
| Reference | `in={[ref("a")]}`, `of={ref("b")}` | no                          | no                                                                                               | chips with ×, wires                          | `link_nodes`, `unlink_nodes`                                       |
| Source    | `src="media/run.mp4"`              | no                          | no                                                                                               | media picker                                 | `replace_media`                                                    |

Keyframe operations are the timeline's: `set_param { t }` (add, change, remove, split), `move_keyframes`,
`delete_keyframes`, `ease_keyframes`, `paste_keyframes`. A kind without keyframes shows no ◇ in any view, and its
timeline row is drawn dashed.

## 3. Layers

<a id="layers"></a>

| Layer        | Tag                          | Initial state | Sections in the timeline and panel  | Nodes it may hold               |
| ------------ | ---------------------------- | ------------- | ----------------------------------- | ------------------------------- |
| Generic      | `Layer`                      | vector        | 内容, 效果, 变换                    | every vector node, every effect |
| Text         | `Text`                       | vector        | 文字, 效果, 变换                    | effects                         |
| Image        | `Image`                      | pixel         | 效果, 变换 (source not keyed)       | effects                         |
| Video        | `Video`                      | pixel         | 效果, 变换, 音频                    | effects; sound effects          |
| Composition  | its import's tag (`<Intro>`) | pixel         | 效果, 变换, its own parameters      | effects                         |
| Audio        | `Audio`                      | sound         | 音频                                | sound effects, in order         |
| Adjustment   | an image effect at the top   | none          | that effect's values, `to`          | none (it is the effect)         |
| Web content  | `Html`                       | pixel         | 效果, 变换, its plugin's parameters | effects                         |
| Null, Camera | `Null`, `Camera`             | none          | 变换 (a camera: its lens too)       | none                            |

Every layer with a picture has the transform `x`, `y`, `scale`, `rotate`, `opacity` (keyable) and `blend` (choice),
and `start`, `duration` (timing, changed by the timeline's operations).

## 4. Nodes

<a id="node-catalogue"></a>

Each node: its stage, its inputs (port, type, how many, ordered or not), what it outputs, and its values. A port takes
only its type; `Path` is an outline with no paint, `Vector` paint that is still sharp at any size, `Pixel` a picture,
`Points` particles.

| Node                        | Stage | Inputs                                                                   | Output                            | Values (all keyable unless marked)                                                                                                                                                                                                         |
| --------------------------- | ----- | ------------------------------------------------------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Rect`                      | 1     | none                                                                     | Path; with `fill`/`stroke` Vector | `w h`, `radius`, `x y`, `rotate`, `fill`?, `stroke`?, `strokeWidth`                                                                                                                                                                        |
| `Ellipse`                   | 1     | none                                                                     | as `Rect`                         | `w h`, `x y`, `fill`?, `stroke`?, `strokeWidth`                                                                                                                                                                                            |
| `Polygon`, `Star`           | 1     | none                                                                     | as `Rect`                         | `sides` / `points` (integer), `radius`, `inner`, `x y`, paint                                                                                                                                                                              |
| `Path`                      | 1     | none                                                                     | as `Rect`                         | `d` (text, held), `x y`, paint                                                                                                                                                                                                             |
| `Text`                      | 1     | `path`: Path, at most 1                                                  | Vector                            | `text` (held), `size`, `font` (choice), `x y`, `fill`, per-unit expressions; with a `path` its glyphs run along it, turned to it, from `pathOffset` (a share of its length, looping on a closed path) where its `align` point sits (#1731) |
| `Union`, `Intersect`, `Xor` | 1     | `in`: Path, 1 or more, unordered                                         | Path; with `fill` Vector          | `x y`, `rotate`, `fill`?                                                                                                                                                                                                                   |
| `Subtract`                  | 1     | `in`: Path, 2 or more, ordered (the first minus the rest)                | as `Union`                        | as `Union`                                                                                                                                                                                                                                 |
| `Morph`                     | 1     | `in`: Path, exactly 2, ordered                                           | Path; with `fill` Vector          | `progress`, `fill`?                                                                                                                                                                                                                        |
| `Outline`                   | 1     | `in`: a Text, exactly 1                                                  | Path; with `fill`/`stroke` Vector | the text's glyphs as one path where it is drawn, its look ignored (#1728)                                                                                                                                                                  |
| `Trim`                      | 1     | `in`: Path, exactly 1                                                    | Path; with `stroke` Vector        | `start`, `end`, `offset` (wraps), `each` (each subpath at once, not keyed), `stroke`? (#1729)                                                                                                                                              |
| `Repeat`                    | 1     | `in`: Vector, 1 or more, ordered (stacking in each copy)                 | Vector                            | `count` (integer), `gap`, `columns` (integer), `x y`                                                                                                                                                                                       |
| `Units`                     | 1     | `of`: a Text, exactly 1; `in`: Vector, 1 or more (each unit's, in order) | Vector                            | `split` (choice: chars, words, auto, lines; not keyed); its nodes read the unit as `p` (`i n u x y w h word line punct cjk`), a `Text` with no `text` draws the unit in its text's look (#1726)                                            |
| `Row`, `Column`             | 1     | `in`: Vector, 1 or more, ordered (along the axis)                        | Vector                            | `gap`, `padding`, `align` (choice), `fill`?                                                                                                                                                                                                |
| `Emitter`                   | 1     | `from`: Path, at most 1 (or held)                                        | Points                            | `rate`, `seed` (integer, not keyed), `x y`, `angle`, `spread`, `speed`, `life`, `on` (choice: area, edge; not keyed): with a path each is born on it as it is at that birth (#1730)                                                        |
| `Solver`                    | 1     | `in`: Points, exactly 1                                                  | Points                            | `gravity`, `drag`, `wind`                                                                                                                                                                                                                  |
| `Instances`                 | 1     | `in`: Points, exactly 1; `of`: Vector, exactly 1                         | Vector                            | `scale`, `shrink` (not keyed); each copy reads its particle as `p` (`i`, and `x y` where it was born)                                                                                                                                      |
| `Draw`                      | 2     | `in`: Vectors, 1 or more, ordered (the stacking)                         | Pixel                             | none (its list is its order)                                                                                                                                                                                                               |
| `Shader` generator          | 3     | none (first node of a `Layer`)                                           | Pixel                             | its declared uniforms                                                                                                                                                                                                                      |
| `Grade`                     | 3     | `in`: Pixel, exactly 1                                                   | Pixel                             | `exposure`, `contrast`, `saturation`, `temperature`, `lut` (source)                                                                                                                                                                        |
| `Blur`, `Glow`, `Shadow`    | 3     | `in`: Pixel, exactly 1                                                   | Pixel                             | `radius` / `blur`, `color`, `y`, `opacity`                                                                                                                                                                                                 |
| `Displace`                  | 3     | `in`: Pixel, exactly 1; `map`: Pixel, exactly 1                          | Pixel                             | `x`, `y`                                                                                                                                                                                                                                   |
| `Shader` filter             | 3     | `in`: Pixel, exactly 1                                                   | Pixel                             | its declared uniforms                                                                                                                                                                                                                      |
| A shader file's instance    | 3     | `in`: Pixel, exactly 1                                                   | Pixel                             | its file's `params`                                                                                                                                                                                                                        |
| `Output`                    | 6     | `in`: Pixel, exactly 1                                                   | the layer                         | the layer's transform, matte, blend                                                                                                                                                                                                        |

A sound's effects (`Denoise`, `HighPass`, `LowPass`, `Eq`, `Compressor`, `Gate`, `DeEsser`, `DeHum`, `Limiter`, `Reverb`, `PitchShift`, `RingModulator`, `Echo`, `Distortion`) are written
inside its `<Audio>` or `<Video>` and run on its samples in the order written, before its volume and fades; they take
no wires. Each value is keyable unless its effect says otherwise (`list_sound_effects`; [media](media.md#sound-effects)).
A `Denoise` works on the whole file before the others run, so it comes first ([media](media.md#denoise)).

Every wire is written; nothing is implicit, but in a video or an image (below) ([layers and nodes](tsx-expressions.md#layers-and-nodes)). A vector
layer holds one `Draw` and one `Output`; a pixel layer with effects holds one `Output`; a layer with no nodes is its
own picture. A layer's transform, track matte and blend (stages 4 to 6) are the layer's own values, shown on its
`Output` box, not nodes
([layers and nodes](tsx-expressions.md#layers-and-nodes)).

<a id="picture-effects"></a>

**A picture's effects** ([#2660](https://github.com/HumanHarness/MOGA/issues/2660)). A `<Video>` or an `<Image>` holds
its effects itself, so its source, cut, speed, sound and place stay where every operation reads them:

```tsx
<Video id="clip" src="media/a.mp4" start={1} duration={4} speed={1.5}>
  <HighPass id="low" />
  <Grade id="warm" temperature={0.2} />
  <Glow id="glow" radius={12} />
</Video>
```

- They run in the order written, the first on the element's own picture, and the last is what the layer shows. Nothing
  is wired: an effect here has no `in`, and there is no `Draw` and no `Output`. This is the one place of the graph
  whose wires are not written, because two people can edit it at once. With an `Output`, two first effects added at
  once brought two of them, and one deleted as another was added left a wire to nothing: either way the video was not
  drawn. An order has no such state, so every merge of two edits draws.
- It holds only `Grade`, `Blur`, `Glow`, `Shadow` and shader filters; a `Displace` needs a map, which a `<Layer>` holds.
- A video's sound effects run on the sound alone, in their own order; the two kinds may stand between each other. With
  the last effect deleted the element is as it was first written.
- The graph view draws the wires the order means, and an `Output` box, neither of them in the file. A preset saved from
  it is a `<Layer>` with its wires written, as every preset is; applying one writes its effects here in their order.
- Keyframes of an effect are on the layer's own time, as those of the element are; its `speed` and `offset` change what
  the source plays, not them.
- Its box on the frame, its handles and what moves with it (transform, opacity, `blend`, `matte`, `blur`) are the
  layer's, around the effects; `fit`, `radius` and the colour settings of its file are its picture's, under them.
- `Html` holds no effects yet.

Enforced by `engine/format/src/format/picture_effects.rs`, `core/node-edits.ts`; `test/picture-effects.test.ts`,
`test/picture-effects-monkey.test.ts`, `test/picture-effects-sync.test.ts` (two copies at once),
`studio/test/picture-effects.test.tsx`, `formal/picture-effects`.

## 5. Lint: what stops a layer from drawing

<a id="lint"></a>

The same checks run on a file an agent wrote, on every operation's result, and in the Studio as the person works. An
**error** in a layer's graph stops that layer from drawing, and only that layer: the rest of the composition draws.
An error on one attribute only (a value of the wrong kind, out of range) makes that attribute fall back to its default,
as [when a reference breaks](tsx-expressions.md#when-a-reference-breaks) says; only a parse error, a version the
Studio does not know, or a file it cannot export fail the whole file. A **warning** draws.

| Code                     | When                                                                                                                                                                    | Severity                | Says                                                                   |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------- |
| `node-stage`             | a node in a layer whose initial state does not have its stage (`<Video><Union>`), after a later stage (`<Layer><Glow /><Rect /></Layer>`), or an effect outside a layer | error                   | where it goes                                                          |
| `node-type`              | a reference into a port of another type (a Vector into `Union.in`)                                                                                                      | error                   | the port's type, the node's output, and the fix (add or remove a fill) |
| `node-arity`             | a port with fewer or more inputs than it takes (`Morph` with one Path)                                                                                                  | error                   | how many it takes                                                      |
| `node-missing`           | a reference to an id that is not a node of this layer                                                                                                                   | error                   | the id; the nearest id of the layer                                    |
| `node-cross-layer`       | a reference to a node of another layer                                                                                                                                  | error                   | a picture never crosses layers; use a composition or a matte           |
| `node-cycle`             | references that loop                                                                                                                                                    | error                   | the loop, in order                                                     |
| `node-order`             | an input written below the node that takes it                                                                                                                           | error                   | move it up; the Studio's writes never do this                          |
| `id-duplicate`           | two layers or nodes of one composition with one id                                                                                                                      | error                   | both lines                                                             |
| `layer-holds`            | a layer inside a layer (`<Layer><Video /></Layer>`)                                                                                                                     | error                   | several pictures together are a composition                            |
| `draw-missing`           | a vector layer with nodes and no `Draw`, or with two                                                                                                                    | error                   | the nodes it would list; the fix writes it                             |
| `output-missing`         | a layer with nodes and no `Output`, or with two                                                                                                                         | error                   | the last picture; the fix writes it                                    |
| `draws-nothing`          | a Path in Draw's list with no fill or stroke                                                                                                                            | warning                 | give it a fill, or take it into a path operation                       |
| `no-size`                | a `Row` or `Column` lays out an item with no size (an empty group, a Repeat): it takes no room                                                                          | warning                 | give it a w and h, or put a shape or text in it                        |
| `unused`                 | a node that no node takes and Draw does not list: it is not drawn; an effect Output does not reach: it is not shown                                                     | warning                 | not drawn: add it to Draw, connect it, or delete it                    |
| `value-kind`             | a value of the wrong kind, keyframes on a value without them                                                                                                            | error on that attribute | the kind it takes; the attribute uses its default                      |
| `value-range`            | out of range (`count={-1}`)                                                                                                                                             | error on that attribute | the range                                                              |
| `bad-shader`             | a `<Shader>`'s or a `<Step>`'s GLSL does not compile; one that reads `uIn` and takes no `in`, or a step's picture no attribute names                                    | error                   | the compiler's message, at the line of `frag` it stops at              |
| `shader-uniform-unset`   | a uniform the shader declares that no attribute gives                                                                                                                   | warning                 | it reads 0; give it a value                                            |
| `shader-uniform-unknown` | an attribute `uName` the shader declares no uniform for                                                                                                                 | warning                 | it changes nothing; the nearest uniform's name                         |

A layer with an error is shown as such everywhere: its timeline bar striped with the error colour and a mark, its row
and its node's box with the message on hover, the code panel's line, and nothing of it in the frame. Fixing it (by any
of the operations below, by undo, or by an agent's write) draws it again on the next frame.

## 6. Actions and operations

<a id="actions"></a>

What a person does, where, and the one operation it sends when the hand lets go. Every operation also comes from the CLI,
MCP and HTTP. `T` timeline, `P` parameter panel, `G` graph view, `A` an agent's TSX.

| Action                                     | Where     | Operation                                                                    | Refused when (says why)                                                                 | Monkey's values               |
| ------------------------------------------ | --------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------- |
| New layer (text, shape, adjustment)        | T         | `add_elements`                                                               | as the timeline                                                                         | kind, playhead                |
| Add a node (内容 ＋, 效果 ＋, graph ＋)    | T P G     | `add_nodes { element, kind, after?, values? }`                               | the layer's initial state lacks the stage; a locked layer                               | kind of the layer's catalogue |
| Delete nodes                               | T P G     | `delete_nodes { element, nodes }`                                            | locked; a consumer's port would be left short (`node-arity`, names it)                  | 1–3 nodes                     |
| Rename a node                              | T P G     | `rename_node { element, node, to }`                                          | taken id; references to it are renamed in the same write                                | name                          |
| Connect (drag an output onto an input)     | G         | `link_nodes { element, from, to, port, at? }`                                | `node-type`, `node-cycle`, `node-arity` (a single port is replaced, not refused)        | a pair, a port                |
| Disconnect (× on a chip, Delete on a wire) | P G T     | `unlink_nodes { element, from, to, port }`                                   |                                                                                         | a wire                        |
| Drop onto Draw (draw it directly)          | G         | `link_nodes { to: Draw }`, then `unlink_nodes` from its consumers, one write |                                                                                         | a node                        |
| Reorder stacking or the effect chain       | T P G     | `order_nodes { element, nodes, before? }`                                    | an input would come after its consumer (the write moves it instead)                     | a node, a place               |
| Set a value (scrub, type, swatch, choice)  | T P G A   | `set_param { element, node?, name, value, t? }`                              | `value-kind`, `value-range`; locked                                                     | value of the kind             |
| Start keyframes, add or remove one (◇)     | T P G     | `set_param { t }`, `set_param { t, remove }`                                 | a kind without keyframes                                                                | prop                          |
| Move, delete, ease, paste keyframes        | T P       | the timeline's keyframe operations, with `node?`                             | as the timeline                                                                         | as the timeline               |
| Remove a fill (make a path) / add one      | P G       | `set_param { value: null }` / `{ value }`                                    | the fill has keyframes; the node's consumers would no longer take its type (says which) | node                          |
| Set several layers' transform at once      | P (multi) | `transform_elements` or `set_param` per layer, one write                     | a locked layer                                                                          | Δ, layers                     |
| Move a box                                 | G         | `place_nodes { composition, element, at }` (graph.json only)                 |                                                                                         | Δx, Δy                        |
| Draw, move, resize, rename, delete a frame | G         | `place_nodes { frames }` (graph.json only)                                   |                                                                                         | a rect, a title               |
| Tidy the graph                             | G         | `place_nodes` for every box                                                  |                                                                                         |                               |
| Write the TSX                              | A         | the file, through the [TSX format](tsx-format.md)                            | parse error (the whole file)                                                            | the fixture files, mutated    |
| Undo, redo                                 | all       | `undo`, `redo`                                                               |                                                                                         |                               |

Every write that adds a node also writes its wire, where the person sees it: a vector node added on its own is put
at the end of Draw's list (the top of the stacking), an effect is put after the last picture and `Output` is
pointed at it, and a new `<Layer>` is written with its `Draw` and `Output`. The change list and the code panel show
those references as written; nothing is added that the file does not say.

`set_param` gains `node` (the node's id inside `element`), so the timeline's keyframe operations reach a node's values
the same way they reach a layer's. `place_nodes` writes graph.json only; it is an operation (one undo step, synced)
but never changes a frame key. Opening sections, selection, zoom and scrolling of the graph, and which layer it shows
change only the Studio's state.

## 7. States of the panels

<a id="states"></a>

**The preview's tab column (layout A; in B the same values are in the properties panel, with the headers of the
table below).** As it is now: the composition's layer list is a fold, and a press on a layer
opens its values right under its row, scrolling with the list (`ElementValues` in `param-rows.tsx`), never a page of
its own; several layers may be open at once, and a second press folds it. Opened, a layer shows a chip for the values
with keyframes and one for all, its time, then its sections and nodes, each a fold, with the same rows as the timeline
(one value, one ◇). Over the play bar, the keyframe row (`param-keys.tsx`) has a chip for all and one per value with
keyframes, nodes' values included: with one picked its keyframes are drawn in its colour and can be dragged; a press
on any takes the playhead there. So keyframes can be set, moved and eased with the timeline closed.

Selection is one of: nothing, one layer, several layers, one node, one value (row), keyframes, one wire. The
[mock-up](https://claude.ai/artifact/QVhkEfwoKS6LxXR7eW4k23)'s 看面板标题 buttons show each.

| Selection | Parameter panel's header and body                                                                                                               | Graph view                                                            |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Nothing   | the composition (size, length, fps); its layer list                                                                                             | the composition's graph: a box per layer, the references between them |
| One layer | kind, id, a chip per value with keyframes (全部 n); time, then its sections, nested open                                                        | the layer's graph, by stage                                           |
| Several   | “n 个图层” with a chip each; each of the values they share, 混合 where they differ; a drag adds the same amount to each, typing sets each to it | “one graph at a time”: a chip per layer picks which                   |
| One node  | layer › node, kind, output type; its inputs as chips, its values, its upstream nodes, its place in the stacking                                 | the layer's graph, the node's box marked                              |
| Keyframes | n keyframes: value, time (one), ease for all; delete, go to                                                                                     | unchanged                                                             |
| One wire  | unchanged                                                                                                                                       | the wire marked; Delete disconnects                                   |

**States of a node, and what each allows.** A node is in exactly one of these, read from the document; the Studio's
pick and hold sit on top of it. The monkey's catalogue enables an action only in the states listed here, and checks
that the same action in any other state is refused with its reason and changes nothing.

| State        | When                                                                   | Allows                                                                                              | Refuses (says why)                                             |
| ------------ | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Drawn        | its wires reach `Output` (through Draw's list or a node that takes it) | every operation of [§6](#actions); as a source of `link_nodes`                                      | `delete_nodes` or `unlink_nodes` that would leave a port short |
| Unused       | no node takes it and Draw does not list it: it is not drawn (`unused`) | as Drawn; adding it to Draw or connecting it makes it Drawn                                         |                                                                |
| Broken       | its layer has an error of [§5](#lint) that names it                    | every operation that could fix it: `set_param`, `link_nodes`, `unlink_nodes`, `order_nodes`, delete | nothing more than Drawn; it draws nothing, nor does its layer  |
| Falling back | one of its values has `value-kind` or `value-range`                    | as Drawn; that value draws its default until set again                                              |                                                                |
| Locked       | its layer is locked                                                    | picking, opening, reading; `place_nodes` (a place is not the document)                              | every write to the TSX: says the layer is locked               |
| Gone         | deleted here or by another copy while picked or held                   | nothing; the pick drops it                                                                          | every operation naming it: says it was deleted                 |

**Every state is shown, none is hidden** (VeReach, 2026-12-13). A node's state is a label on its box in the graph,
on its row in the timeline and the tab column, and on its line in the code panel: 已绘制, 未使用 (not drawn, and why),
出错 (the message), 回退 (which value), 已锁定. Its wires are drawn whatever its state, and the boxes its picture
passes through on the way to `Output` are marked when it is picked, so the path from a shape to the frame is always
visible. The Studio's own state machines are shown the same way: the graph view's status line names the gesture and
its state (空闲; 拖动节点; 拖出连线, with the port it would land on, or why it would be refused; 写入中; 已撤回, with
why), and the selection's state is the panel header of the table above. Nothing the Studio writes is outside the file:
a wire it adds is a reference the code panel shows, flashed as it is written.

A gesture in the graph view goes through the held states of the timeline (idle → holding → writing → settling): a box
dragged, a wire dragged from an output (while held, the inputs that would take it are marked and the others dimmed;
let go on one sends `link_nodes`, anywhere else nothing), a value scrubbed. Escape, a cancelled pointer or the copy
becoming a reader drops the hold and writes nothing. If another copy deletes the node or changes its type during the
hold, the write is refused with the reason and the view shows the document.

## 8. Invariants

<a id="invariants"></a>

After every operation, and after every file an agent writes that passes lint:

- `N1` Every reference in a layer names a node of that layer (`matte`, `to`, `parent`, `prop` name layers, as
  [references](tsx-expressions.md#references-one-way-to-name-another-element) say).
- `N2` The references of a layer have no loop, and every input is written above the node that takes it.
- `N3` Every port holds inputs of its type, as many as it takes.
- `N4` Every node is in a stage its layer has, and stage order holds in the source.
- `N5` A vector layer with nodes has exactly one `Draw` and one `Output`, a pixel layer with nodes one `Output`;
  every node is in Draw's list or taken by a node, unless the person took it out of Draw's list (then it is shown
  as 未使用): a node the Studio adds goes into the list, one taken leaves it, one no longer taken goes back.
- `N6` A value without keyframes in its kind has none; a value with keyframes has at least one.
- `N7` graph.json names only nodes that exist (a deleted node's place is dropped with it), and nothing in it changes a
  frame key.
- `N8` A layer with a lint error draws nothing and every other layer draws as it would without it.
- `N9` Undo after any operation gives back the same TSX, graph.json and frame keys.

## 9. Checking it

<a id="checks"></a>

- **The catalogue.** `test/monkey/catalogue.ts` gains every action of [§6](#actions) with its values, enabled by the
  selection and the layer's kind; the catalogue test fails when an operation has no entry or a node of
  [§4](#node-catalogue) has no action that adds it. A table test checks every node's ports and values against the
  engine's own list, so the catalogue and the engine cannot drift.
- **Monkey (document level).** Random actions, including refused ones, from the fixture compositions and from TSX files
  mutated the way agents err (a reference renamed, a fill removed, a node moved below its consumer). After every step
  `N1`–`N9`, frame keys equal a cold project's, and a refusal changed nothing.
- **Monkey (Studio level, web target).** The same actions through the panels for thousands of steps, every layout of
  the mock-up's three that ships: the heap after a forced collection stays within a bound of where it started, the
  number of DOM nodes and listeners of the graph view stays proportional to the boxes shown, and every step answers
  within its budget (a scrub frame within one display frame; a link within 100 ms) at 200 nodes in a layer.
- **Oracles.** Moving a box changes no frame. Connecting a shape into a Union then disconnecting it gives back every
  frame. Adding a keyframe at the playhead without changing the value changes no frame (`split`). A lint error in one
  layer leaves every other layer's frames as they were.
- **TLC.** `formal/graph-held/`: the held gestures of [§7](#states) with remote edits and agent writes during a hold
  (`OneWritePerRelease`, `NoSilentOverwrite`, `RefusedLinkChangesNothing`), each with a config that takes its guard out
  and must fail. `formal/node-lint/`: the Studio's writes to a layer's nodes (add, delete,
  link, unlink, Draw's list) over three nodes of three kinds, checking `N1`, `N2`, `N3` and `N5`, each guard with a
  config that takes it out and must fail. `N8` is the engine's oracle (`an_error_in_a_layer_stops_only_that_layer`).
- **Studio tests.** Each state of [§7](#states) in `studio/test/`, light and dark.

## 10. What ships, in order

<a id="tracer-bullets"></a>

Each step is one pull request into `feature/wgpu`, cut end to end so it can be seen working: the format, the engine,
the operation and the Studio where the step has them, with its rows in [§6](#actions), its states in [§7](#states),
its invariants in [§8](#invariants) and its checks in [§9](#checks) added in the same pull request. A step is done when
its checks pass and it is merged; the next starts from there. The Studio still reads the JSON document and draws
with the DOM stage until [MOGA 1.0](gpu-engine.md#moga-100-what-it-takes-desktop-and-web-phones-later) items 1 and 2
land (operations on the TSX source, the engine's preview): until then TB1–TB3 ship in the engine and its CLI, TB4's
edits ship as functions over the TSX tree with their monkey, and the panels follow those items. The foundation comes first (TB1–TB6), then the panels
(TB7–TB14), then the Studio monkey over all of it (TB15).

**Foundation: the document, its lint and its sync.**

- **What ships first (TB1).** `<Layer>`, `<Draw>` and `<Output>` in the [TSX format](tsx-format.md) and the engine
  (`engine/format/src/format.rs`), with `ref("id")` as a value: a layer holds stage-1 nodes, `Draw` names the ones it
  stacks (`in={[ref(…)]}`, in that order) and `Output` names what the layer shows (`in={ref("draw")}`); the layer has
  the transform, matte, blend and time of any element on its tag. Nothing is drawn that `Draw` does not list. Lint
  `layer-holds`, `draw-missing`, `output-missing`, `node-missing`, `node-order`, `unused`, each with the fix it writes.
  Checks: a test per lint code; a fixture whose `<Layer>` frames equal the same shapes written as today's `Group`;
  the TSX round trip of `core/tsx-tree.ts`.
- **Then (TB2).** `in={[ref("a"), ref("b")]}` on the path combiners (`Union`, `Intersect`, `Subtract`, `Xor`), `Morph`
  and `Trim`: a node another takes is drawn through it. The engine reads the node table of [§4](#node-catalogue) for
  every port's type and count. Lint `node-type`, `node-arity`, `node-cross-layer`, `node-cycle`, `draws-nothing`.
  Nested inputs (today's `<Union><Rect /><Ellipse /></Union>`) still compile. Checks: a test per lint code, its
  message and its fix; a Union by reference draws as the Union that nests the same shapes. `Trim` and the table test
  of [§9](#checks) come with the node table (TB6).
- **Then (TB2b).** `engine/convert.ts` writes the new form (`engine/explicit.ts`): every `Group` that only holds
  shapes becomes a `<Layer>` with its `Draw` (what the group drew, in its order) and `Output`, and each path
  operation's nested inputs are written above it and named in `in`. A `Group` that times, masks, clips, turns in depth
  or holds anything that is not a node stays until `Group` becomes a folder only. Checks:
  `test/explicit-layers.test.ts` (every layer made breaks no rule, on every engine TSX file). The form
  before it, with groups that place, does not compile any more, so there is nothing left to draw it against; what
  depends on depth is drawn in `test/depth-render.test.ts`. A file the tree cannot read, such as one where
  the converter gives two siblings one id, is still written as before.
- **Then (TB3).** An error stops only its layer: the engine reads a layer with an error of [§5](#lint) (so what
  follows it still resolves), leaves it out of the picture and draws the rest; only an error outside every layer
  stops the file. Checks: the oracle that an error in one layer leaves every other layer's frames as they were
  (`N8`); `formal/node-lint/` with TLC ([§9](#checks)). Still to come: an attribute error drawing that attribute's
  default, and the Studio marking the layer (with the panels).
- **Then (TB4).** The node writes: `add_nodes`, `delete_nodes`, `rename_node`, `link_nodes`, `unlink_nodes`, Draw's
  order, and a node taken out of Draw's list or put back, as pure writes on a layer of the TSX tree live sync carries
  (`core/node-edits.ts`): each refused as [§6](#actions) says, writing every wire it makes (an input above its
  consumer, references renamed with the node). Checks: the document monkey (`test/node-edits.test.ts`) with `N1`,
  `N2`, `N3` and `N5` after every step, refused writes included, and each file printed and read back the same.
- **Then (TB4b), once operations read TSX (1.0 item 1).** The same writes as operations in `ops/registry.ts`, from
  the CLI, MCP and HTTP, with `set_param { node }`, one undo step each, synced as a patch like every other
  operation. Checks: every row of [§6](#actions) in `test/monkey/catalogue.ts`, enabled by the states of
  [§7](#states); `N6` and `N9`; the live-sync model and stress test
  ([`verify-live-sync`](../../.agents/skills/verify-live-sync/SKILL.md)) with node operations from two copies at once.
- **Then (TB5).** graph.json (`core/node-places.ts`): `place_nodes` writes a box's place and the frames a person
  draws (moved with the boxes in them, resized, renamed, deleted), one file beside the composition, synced as JSON so
  two moves at once both keep, never in a frame key; a deleted node's place goes with it, a renamed one keeps its
  place, and a node with no place is placed by the auto layout and keeps it once moved. Checks: `N7` under random
  node writes and moves (`test/node-places.test.ts`); two copies moving two boxes at once. As operations with TB4b.
- **Then (TB6).** The rest of the catalogue, a pull request per row group of [§4](#node-catalogue):
  - `Repeat`, `Row` and `Column` with `in` (TB6a): each takes one or more nodes of any kind, in order, written above
    it, and draws as the form that nests them (`engine/format/src/format.rs` `takes_drawn`); a node one takes leaves Draw's
    list. `core/node-edits.ts` writes them, and `engine/explicit.ts` turns their nested form into `in`. Checks: the
    engine tests that each draws as its nested form at three times, and the arity and order lint; the `dots` layer of
    `engine/fixture/source/layers.tsx`; every fixture and example still draws the same frames.
  - `Emitter`, `Solver`, `Instances` (TB6g). An `<Emitter>` makes particles: one born every 1 / `rate` s (`rate` read
    where it starts), sent from `x y` at its birth at between half and all of `speed` px/s, `spread` degrees about
    `angle`, living `life` s; `seed` picks the same ones every time. A `<Solver in>` moves them by `gravity` (px/s²,
    down) and `drag` (1/s), worked out exactly (v' = g − k v), so a frame still depends only on `t` with no steps or
    checkpoints. An `<Instances in of>` draws the node `of` names at each living particle, which reads its particle's
    index as `i` (`rand(i)`), smaller as it ages with `shrink`; it is what Draw lists. Particles are drawn only by an
    Instances: Draw listing an Emitter or a Solver, a Solver or an Instances taking anything else, and an `of` that is
    particles are `node-type` (`engine/format/src/format.rs` `particles`; `core/node-edits.ts` `points`). Checks: the engine
    test that counts the particles living at two times, that one is where it was whichever way the playhead came and
    under gravity below its straight line, and the lint; `engine/fixture/source/particles.tsx` rendered.
  - **A gust leaves the particles moving (FR2, DP2).** A particle that was alive in a gust must keep moving after
    it ends, even on a direct seek. One born afterwards must miss the gust. Set `wind` on the Solver to give a
    horizontal acceleration in px/s², positive right. Record a gesture as number keys, or write, for example,
    `wind={t => t < 0.5 ? 0 : t < 0.75 ? 1200 : 0}`. Omit it to keep the original analytical path.
    Use `set_tsx_attr` with the Solver id and `attr: "wind"` to edit it. A measurement such as
    `positionOf` reads the current layout. Use recorded keys to replay a moving control.
    The wind starts at rest. The emitter still supplies the birth time, place, speed, life and seed. Only whole
    120 Hz steps between birth and the local playhead count. Each takes its acceleration at its start. As in the
    analytical path the current drag applies to the whole flight. Each drawing thread caches up to eight seconds
    of displacement and velocity from the second of the oldest living birth, checking the actual samples on replay.
    A change invalidates the following steps. Longer flights continue from the last checkpoint. The
    source remains sufficient for an offline render. To freeze a result across changes of solver or platform,
    render the layer to footage with alpha. Check with `cargo test --manifest-path engine/Cargo.toml --lib --test wind`.
  - **Vary a spray and bend its flight (FR2, DP2, #1939).** Give each birth an independent speed, life and
    size within the author's ranges. Keep the existing angle, speed and path draws at seed slots 0–2 and use
    slots 3 and 4 for life and size. Derive each axis of turbulence from its own noise seed. Seeking straight
    to a frame must give the same living copies, placements and velocities as playing through it. Both attraction
    and turbulence accelerate the particle in layer space. Sample the force at the start and midpoint of each
    step from birth, including the particle's displacement from earlier forces and whole wind steps. Use the
    analytical drag response over the step with the midpoint acceleration. The step is 1/120 s, shortened at
    the playhead. For a life above 10 s use the smallest whole multiple of that step that fits the lifetime in
    1,200 steps, chosen at birth so the grid stays put. The limit applies only to these new forces. See
    [the particle controls](../motion-spec.md#particle-forces-and-variation-in-moga-tsx).
  - **Resume each flight instead of replaying it (#2079).** A keyed or expression turbulence is read on the whole
    120 Hz step at or before each step's start, so a change bends a flight only from when it happens, as wind
    does; reading it at the playhead rewrote every living particle's past. Each drawing thread keeps, for up to
    four emitters, every living flight's displacement and velocity after its last whole step, with what that
    flight was born with (place, launch, life). The next frame continues from there, so playing forward costs
    the steps since the last frame, not the particle's age (10,000 turbulent particles: 398 ms to 5 ms a
    frame on a 4-core CPU), and gives bit for bit the flight a cold seek integrates from birth. A change to
    the emitter's shared inputs (seed, rate, gravity, drag, attractor, a fixed turbulence) picks another
    entry; a changed turbulence sample or wind history where both runs have one, a new wind origin, or a seek
    back to before the oldest living birth drops the kept flights. A frame keeps no flight born after its last
    living one: a seek back checks the inputs only up to then, so a flight kept from later would survive a key
    changed after then (`a_key_changed_after_a_seek_back_bends_every_flight_as_a_cold_seek_does`). Unlike a whole-system simulation (EffectCraft's `SimCache`, After Effects'
    particle plug-ins), particles here never act on each other, so a cold seek costs at most the longest life,
    not the time since the layer began: no periodic checkpoints are kept for seeks. Check with
    `cargo test --manifest-path engine/Cargo.toml -p moga-format --test particle_forces`.
  - **Fly the flights on every core (#2085).** Flights never act on each other, so from 1,024 particles a frame's
    flights split over as many threads as the computer has, at the drawing thread's priority since it waits for
    them, and on one thread in the web's Wasm build. The runs are cut by the steps each has left, not by count: on
    a cold seek the oldest flights hold most of the work. 100,000 turbulent particles living 10 s: a cold seek from
    3.9 s to 1.3 s on four cores. Splitting changes no number (`flights_split_over_threads_come_out_bit_for_bit_as_on_one`).
  - **Keep 100,000 particle candidates (#2081).** With each flight resumed and the flights flown on every core, the
    cap is no longer what makes a turbulent spray slow, and drawing scales linearly (100,000 copies ~243 ms on
    lavapipe). An emitter keeps the newest 100,000 candidates and `rate` accepts up to 100,000 a second, so a
    one-second life can fill it. A cold seek still integrates every living flight from birth: ~1.3 s for 100,000
    turbulent particles living 10 s on four cores. Each copy's shapes are a row in one storage table of the GPU,
    which holds 128 MiB on most devices (about 700,000 shapes, so 100,000 copies of a seven-shape picture): a
    frame past it is not drawn and fails with a message saying so (`Renderer::refused_frame`), where the device
    would have refused it.
  - The stage-3 nodes inside a layer, which reach the engine's picture passes. `Blur` and `Grade` first (TB6c): each
    takes exactly one picture in `in`, `<Draw>` or the effect before it, written above what takes it, and `<Output>`
    shows `<Draw>` or the last effect of that chain; the engine draws the chain as adjustments of the layer, in order
    (`engine/format/src/format.rs` `effect_in`, `drawn`), separate from the layer's depth of field. Then `Glow` and `Shadow`
    (TB6d), from the passes the engine has: each lays a blurred copy of the picture so far under it, a shadow's shape
    in its `color` (black at half opacity unless set) moved by `x` `y`, a glow in its `color` or the picture's own,
    added (`through`). Checks: the engine tests that each chain draws as a group written by hand at three times, and
    the lint for a picture Output cannot show, an effect below what takes it, Draw listing an effect, two inputs, and
    an effect outside a layer; the `dots` and `title` layers of `engine/fixture/source/layers.tsx`. Then `Shader` as a
    filter (TB6e): a `<Shader>` with `in` declares `uniform sampler2D uIn;` and reads the picture with
    `texture2D(uIn, uv)` as WebGL gives a texture (premultiplied sRGB, uv from the bottom left, `uRes` the bounds of
    what the layer drew); the engine draws the layer through it into a spare texture and back, before the layer's blur,
    and lays its motion blur down after it, writing what it gives back in linear light (`engine/format/src/shader.rs`,
    `engine/src/gpu.rs` `Kind::Filter`). A `<Shader>` without `in` that reads `uIn` is `bad-shader`. Checks: the
    shader tests for the block and the WGSL, the engine test that it draws as one layer through it, and
    `engine/fixture/source/filter.tsx` rendered. Then `Displace` (TB6f): `in` takes the picture as every effect does,
    and `map` names one node of the layer, written above it, that Draw need not list (a node a map takes is used). The
    map's red moves the picture across by up to `x` px, its green down by up to `y`, mid grey and where the map is not
    drawn not at all, as After Effects' Displacement Map. The engine draws it as a masked group whose mask is the map
    (`MaskMode::Displace`; `engine/src/shaders.wgsl` `displaced`). Checks: the engine test that it draws the map then
    the moved picture, the lint for no map, a map that is not a node, and an effect as a map; and
    `engine/fixture/source/displace.tsx` rendered.
    Then shader files (decided by VeReach, 2026-12-13): a component
    whose one element is a `<Shader>` reading `uIn` is a filter, written once and imported wherever it is used
    (`import Vignette from '…/vignette.tsx'`, then `<Vignette id="v" in={ref("draw")} amount={0.4} />`); each
    parameter its `params` declare is a value of the node, keyframed and checked against its range like any other,
    and passed to a uniform by the `<Shader>`'s own attributes (`uAmount={amount}`). An instance is that `<Shader>`
    under the instance's id, an effect of its layer: one without `in` is `node-arity`, and a layer's own attribute on
    it (`opacity`) is `unknown-prop` (`engine/format/src/format.rs` `filter_of`; `isEffect` in `core/node-edits.ts`). MOGA's
    presets are such files, `engine/library/shaders/` (chromatic aberration, scan lines, CRT, vignette, film grain,
    pixelate, glitch, halftone, posterize, duotone, wave, dissolve), the same format an agent writes its own in.
    Every `<Shader>` is linted: GLSL that does not compile is `bad-shader` at the line of `frag` it stops at, a
    uniform no attribute gives is `shader-uniform-unset` (it reads 0) and an attribute naming no uniform is
    `shader-uniform-unknown`, with the nearest name (both warnings). Checks: the format tests for an imported filter
    with keyframes, its refusals and the lint; `engine/fixture/source/shaders.tsx` (every preset, compiled with no
    finding and rendered).

    Then filters drawn in steps (#2253, 2026-12-20): a glow or a good blur cannot be one shader, so a filter may hold
    `<Step>`s, shaders drawn in order before it, each into a picture of its own:

    ```tsx
    <Shader id="bloom" linear reach={radius} uLight={ref('soft')} frag={`uniform sampler2D uIn; uniform sampler2D uLight; …`}>
      <Step id="bright" resolution={0.5} uThreshold={threshold} frag={`uniform sampler2D uIn; …`} />
      <Step id="soft" resolution={0.25} uFrom={ref('bright')} uRadius={radius} frag={`uniform sampler2D uFrom; uniform float uPx; …`} />
    </Shader>
    ```

    - A step reads the layer's picture as `uIn`, and the picture of any step above it under the name its attribute
      gives (`uFrom={ref('bright')}`, declared `uniform sampler2D uFrom;`). Named by the reader and not by the step, one
      blur's source serves any picture. A step it is not below is `node-missing`, a picture no attribute names
      `bad-shader`, a step nothing reads `unused`. At most 12 steps, each reading `uIn` and up to 4 more.
    - A filter or step can also bind a project picture directly with `uNoise="media/noise.png"` and
      `uniform sampler2D uNoise;`. Use a literal PNG, JPEG or WebP path under `media/`. Each counts toward
      the same four pictures. Each side must fit the WebGPU baseline of 8192 pixels. Sampling returns the
      premultiplied texture values with no colour conversion. The project package and a copied composition bring
      the file even when only an imported shader names it.
    - A step's picture holds half floats as they were written: not clamped, not encoded. `resolution` is its share of
      the filter's size (0.05 to 1): a wide blur at a quarter costs a sixteenth of the pixels. Reading a much larger
      picture skips pixels, so go down by halves. For a fixed picture give both `w={64} h={32}` instead of
      `resolution`. Each side is a whole number from 1 to 2048, independent of preview scale. Fixed pictures share
      4,194,304 pixels per filter (32 MiB of half floats before allocation rounding). Exceeding either limit is
      `out-of-range` on the step.
    - `reach` is how far the filter draws outside what its layer drew, in px of the layer, keyframed like any value;
      without it a glow ends at the picture's edge.
    - `linear` gives `uIn` as premultiplied linear light and takes the result as that, above 1 too, in place of sRGB
      held to 0 to 1. Light added in sRGB turns dull and clips early.
      For compatibility, a filter without steps, `linear` or a declaration of `uIn` keeps the original shader's
      coordinates and clamped premultiplied output, with no sRGB decode.
    - `uPx`, when declared, is how many of the pixels being drawn are one px of the layer, the step's `resolution`
      counted in: a radius in px is `uRadius * uPx`, and looks the same whatever size the layer or the step is drawn at.
    - A frame depends only on its time: step pictures are drawn anew for each frame and nothing is read from the frame
      before (that is #2255). Filters of one frame share the textures, which go two frames after their last use.

    `engine/library/shaders/bloom.tsx` is the first. At 1080p on an M2 Pro it adds 0.8 ms a frame with an 80 px radius,
    where `<Blur>` of the same softness, at full size, adds 5.1 ms. A filter without steps draws the same bytes as
    before. Filters can read picture files. A standalone `<Shader>` box still cannot contain steps. Checks:
    `engine/tests/shader_steps.rs`, the format tests beside `stepped`, and `engine/fixture/source/bloom.tsx` native and in
    the browser.

  Each adds its table rows, its lint tests, its catalogue entries and a fixture.

**The panels: as the [mock-up](https://claude.ai/artifact/QVhkEfwoKS6LxXR7eW4k23) draws them.**

- **Then (TB7).** The tab column (layout A): a layer's row opens its nodes under it and a node's row its values, each
  value one row with its ◇ and its field, keyed-only and all chips, as `ElementValues` does for an element now. Every
  value of [§2](#value-kinds) has its field (number scrub, pair, colour with an off state, choice, switch, text, reference
  chips, source). Studio tests for each kind, light and dark.

  Done first: what the column reads and writes. `read_tsx { path }` answers a composition in TSX as its tree
  (`core/tsx-tree.ts`), with no path the project's by path; `write_tsx_nodes { path, layer, edit }` takes one edit of
  a layer's nodes (value, add, delete, rename, link, unlink, order, drawn), runs it through `core/node-edits.ts` and
  prints the file back, or refuses it with why and leaves the file as it was (`ops/tsx-nodes.ts`,
  `ops/registry/tsx.ts`). A value is source text (`{120}`, `"#f5a524"`, a keyframe list), null taking it away;
  `id`, `in`, `of` and `map` are wires and refused as values (`setValue`). The .tsx is the composition: the preview
  reloads from what was written. Checks: `test/node-edits.test.ts` (values), `test/tsx-nodes.test.ts`. For the graph
  view (TB10, TB11): `read_tsx` answers the composition's places beside its tree (`compositions/<name>.graph.json`,
  null when it has none, and why when it cannot be read), `place_nodes { path, layer, at?, frame? }` writes that file
  alone (boxes by node id, one frame edit), and every `write_tsx_nodes` keeps it to the nodes that exist (`N7`:
  `keepPlaces`, a renamed node keeping its place). A `.graph.json` is never listed as a composition.

  Then the tab: the library lists each composition in TSX (`browse`, a row with its `tsx` file), opened in a `tsx` tab.
  What the tab does with its file is one state machine, `studio/features/tsx-phase.ts`: reading, ready, writing or
  failed (with why), said in the column at all times; one request in flight per file, a read asked for meanwhile (the
  project changed) owed until it is answered, unless a read sent since the change was heard already has it (so a file
  just opened, while the project's own files settle, is read once and not twice), edits made meanwhile sent in order, each written or refused with why
  (shown until the next edit). Closing a tab lets its accepted edits finish. Reopening joins the same queue.
  Deleting the composition or leaving the project cancels unsent edits. The Studio saves the origin returned by
  `info` with each TSX pin. It follows that origin across renames within this copy and supplies it as `ifOrigin`
  on reads and edits. The operation checks it again under the write lock before changing the file. An origin names
  the path the composition began at and the commit that took the one before it there, never the commit that added it
  (`ops/registry/tsx-origin.ts`): a file written outside MOGA is listed before the history has it, and a tab opened
  on it then stays on it once the history does. A new
  composition at the old path therefore cannot inherit the old edits. Older pins without an origin can only
  follow a missing path through history until their first refresh.

  `tsxOpen` (`studio/store.ts`) gives the preview the file, its tree and its revision,
  which goes up only when the text changed, after it was written. The column lists the layers, a layer's nodes with
  what each is (drawn, used, unused) and a node's values by kind (`core/tsx-values.ts`): a number with its
  ◇ (keyframes started at the playhead) or, keyed, its ◆ (a keyframe set there) and its value at the playhead (the engine's, `valuesAt`, asked for the playhead, the file's revision and the open nodes;
  straight between keyframes only where the engine has none), a
  colour, a switch, a text, a wire's nodes, and anything else as its source. A number or a colour is held under the
  hand (`held-tsx.ts`, the held-value module): tuned on the stage, written once as it is let go. Checks:
  `test/tsx-open.test.ts` (a monkey: answers late and out of order, the file changed by others, tabs switched),
  `formal/tsx-open` (TLC; sending a read while a write is in flight puts the file from before the write back),
  `test/tsx-values.test.ts` (every value of the fixtures read and written back the same). `studio/test/tsx-nodes.test.tsx` (the column, light and dark, and a ◇ written).
  Still to come here: a row for each value the node's kind has but the file does not write (from the catalogue).

- **Then (TB8).** The keyframe row over the play bar takes node values: a chip per value with keyframes, its keyframes
  drawn in its colour and dragged to move them (`move_keyframes { node }`), a press taking the playhead there; changing
  a keyed value at the playhead adds a keyframe there from every view.

  Done: in a composition in TSX's tab the row's values are the file's node values written as keyframe lists, each
  named `node/attr` (`studio/features/tsx-keys.ts` `tsxParams`, read from the tree as last read or written, in the
  shape of an element's values, so the row, its chips, its popover and its drags are the element tab's own). What the
  row does to one (set a keyframe, make one, move it, ease it, take it away, add one where the value already is) is
  worked out on that list (`keyEdit`) and written with `write_tsx_nodes` as the value's source, through the same state
  machine as the column's edits; what the list cannot take is refused with why and nothing is written: another
  keyframe already on that frame, an ease that is not a name, token or four numbers, a keyframe added on an eased
  stretch (only a straight one keeps the motion exactly), smoothing (not offered for nodes yet). The last keyframe
  taken away leaves the value resting at it (`N6`). Held keyframes draw on the stage by node and attribute. Checks:
  `test/tsx-keys.test.ts` (the values read from every fixture; each change and refusal; a monkey: a refusal changes
  nothing, keyframes stay one per frame and at least one, a move or an ease changes no value, a split changes no
  moment of a straight motion) and `studio/test/tsx-keys.test.tsx` (the chip, a press taking the playhead, a drag
  written to the file, light and dark). Still to come: a value of a layer's own tag (its `opacity`, its transform) on
  the row, and the curve area under it for node values.

- **Then (TB9).** The timeline opens a layer into its nodes and a node into its values (a key row each), with the
  timeline's picks, drags and popovers reaching `node`. Checks: the timeline's monkey and TLC configs run with node rows.
  As built: a TSX tab puts its file on the timeline (`timelineComposition`, studio/store.ts); timeline_rows answers
  each element a row with `tsx: { path, tag, children, keyed }`, and studio/features/timeline-tree.ts nests them as the
  tree does. One chevron opens an element's values and its children: a layer's nodes in the order written, any other
  element's children top first, each a step in. A value's diamond writes on the node by its row id (`title/plate`,
  core/tsx-attr.ts findElement); the last keyframe taken away is written at rest (set_tsx_attr), since set_param keeps a
  TSX value's last one. A TSX row has the layer switches (off, solo, locked, muted on a row that plays sound), read
  from its element's attributes and written by set_layers ([switches](tsx-format.md#switches)). Checks: the tree's
  layout monkey (test/timeline-tree.test.ts); the held-timing TLA model is unchanged, as node rows write through the same
  timeline operations.
- **Then (TB10).** The graph view, reading: a panel beside the timeline drawing the picked layer's boxes at their
  places, a wire per reference, the Draw box with its stacking, ports coloured by type; the composition's graph when
  nothing is picked; a press picks the node everywhere (the shared pick of [§7](#states)). Checks: Studio tests for
  each selection of the table in [§7](#states).

  Done: 节点图 is a panel of its own (`graph`, under the preview by default, as there is no timeline panel yet),
  drawing what `studio/features/graph-model.ts` works out from the tree and graph.json: a box per child of the picked
  layer with its values as source, a port per wire attribute (`in`, `of`, `map`) in its type's colour (Path teal,
  Vector amber, Pixel green, Points pink), Draw's `in` a row per node it lists, top last, and a wire per reference, dashed
  where it is named inside an expression (`ref`, `prop`, `size`). A box the file gives no place is laid out as
  `autoPlace` does, stepping down its column by its own height; a placed one never moves. With nothing picked, the
  composition's graph: a box per layer (a `<Group>` opened), top first from the left, and a dashed wire per reference
  across layers (`prop`, `parent`, `matte`, `to`, `level`), a layer read by another a row above it. The shared pick is
  `studio/features/tsx-pick.ts` (nothing, a layer, a node, a wire; a pick of what is gone reads as what held it) and
  `tsx-picked.ts` (its state, per file): a press on a box, a wire or a layer's box picks there and in the tab column,
  whose rows pick too and are lit while picked. The view moves by a drag on its background or the wheel, the
  Studio's own state. Checks: `test/graph-model.test.ts` (every fixture: each wire on two boxes, each reference a
  wire, Draw's rows in order, no auto-placed box over another, the composition's graph, the pick's fall-backs) and
  `studio/test/graph-view.test.tsx` (nothing, a layer, a node and a wire picked, from the graph and the column, light
  and dark).

- **Then (TB11).** The graph view, writing: a box dragged (`place_nodes`), a wire dragged from an output with the
  inputs that take it marked and the rest dimmed (`link_nodes`, the refusal said beside the pointer), a wire deleted, a
  node added from the menu, zoom and scroll with the edge scrolling a held drag, frames drawn, moved with what they
  hold, resized, named and deleted. Checks: `formal/graph-held/` with TLC (`OneWritePerRelease`, `NoSilentOverwrite`,
  `RefusedLinkChangesNothing`, each with a config that must fail); the graph's actions in the catalogue.

  Done: what a hand does is one table, `studio/features/graph-gesture.ts` (`GESTURE`: idle, panning, moving, linking,
  framing; one at a time), with `linkAsk` and `unlinkAsk` (the edit a wire let go or cut sends, or why not: Draw's `in`
  is its list, `setDrawn`; a path operation's or a layout's `in` is `linkNodes`; any other port is written in the file).
  `graph-surface.tsx` scrolls (wheel, a drag on the background) and zooms (Ctrl/⌘ + the wheel, − and +, 25% to 200%,
  the Studio's per layer), and runs every drag in the content's own points, scrolling on when a held drag nears an
  edge. A box's header held moves it through the `graph` adapter of the held values (`held-graph.ts`): drawn under the
  hand, written once as it is let go and only when it moved (`place_nodes`), drawn there until the answer is back; the
  first place written carries the places of every box laid out so far, so no other box moves. An output's dot held
  draws a wire: the boxes that take it marked, the rest dimmed, what letting go writes or why not said beside the
  pointer, one `write_tsx_nodes` as it is let go over one that takes it. The crumb row adds a node (the kinds a layer
  draws on its own, and, with a node picked, Union, Repeat, Row and Column taking it; named `rect1`, `rect2`…), cuts
  the wire picked, deletes the node picked, and says why a write was refused. Frames (`graph-frame.tsx`) are drawn
  around the box picked, moved by their grip with the boxes in them, sized by their corner, renamed in place and
  deleted, each one `place_nodes` frame edit. Checks: `formal/graph-held/GraphHeld.tla` (`pnpm verify:graph-held`;
  `WriteOnMove`, `WriteUnmoved`, `DropEarly` and `WriteRefused` must fail), `test/graph-gesture.test.ts` (the table
  walked at random; every wire let go over every input of every fixture and every wire cut gives an edit the layer
  takes or why; every kind the add row offers is added) and `studio/test/graph-edit.test.tsx` (a box moved and kept, a
  wire refused and one written, cut, a node added and deleted, a frame drawn, moved with its box, renamed and deleted,
  zoom, light and dark). The web target cannot hold a drag midway, so what is marked and said while a wire is held is
  checked through `linkAsk`, not on screen. The graph's actions are the ops it sends, `place_nodes` and
  `write_tsx_nodes`, already in the catalogue.

- **Then (TB12).** The code panel: the composition's TSX read only, highlighted, its lines picking what they write and
  the pick showing its lines, the lines a write changed flashed once. Checks: a press on every line of each fixture
  picks the element or node that line writes.

  Done: the TSX part of the tab column switches between its rows and the file (`studio/features/tsx-code-panel.tsx`,
  the switch beside its title, kept while the app is open). The file is shown as last read or written, each line
  numbered and coloured by what it is (a tag, an attribute, a string, a number, a comment, a keyword; `tokens` in
  `studio/features/tsx-code.ts`). What each line writes comes from `read_tsx`'s and `write_tsx_nodes`' `lines`
  (`ops/tsx-lines.ts`, from the same parse as the tree: each element's path, tag, first and last line and each
  attribute's lines), held beside the text they are for and used only while that text is the one shown; until then
  the panel says it is working them out and a press picks nothing. A press on a line picks the deepest `<Layer>` the
  line is in (or the element straight under the composition) and, on a node's line, that node, in the shared pick
  (`lineToPick`); the pick's lines are marked (a wire's: the attribute taking it, `pickLines`). The lines a change of
  the file changed (the same file read or written again with other text) are flashed for 1.2 s, over the pick, and
  each says so to a screen reader (`flashFor`, `tsxFlash` in `tsx-open.ts`, cleared by its own timer unless the file
  changed again). Checks: `test/tsx-lines.test.ts` (every fixture: each element's lines hold its tag),
  `test/tsx-code.test.ts` (a press on every line of each fixture picks what holds it and the pick's lines hold that
  line; tokens lose no character; a monkey: the lines changed are exactly the lines put in; what flashes when) and
  `studio/test/tsx-code.test.tsx` (a node's line and a layer's line picked, a write flashed, light and dark).

- **Then (TB13).** Several layers picked: the header of [§7](#states) with a chip per layer, the transform they share,
  混合 where they differ, a drag adding the same amount to each in one write. Since #2438 every value they share, not
  only the transform: any other number, a colour, a switch or a word written plainly in each, and any element of the
  composition can be in the pick, a caption's `<Text>` as well as a `<Layer>`. What names an element and when it plays
  (`id`, `start`, `duration`) and a text's own words are left out (`studio/features/tsx-layers.ts`).
- **Then (TB14).** Layout B: the properties panel, a column of its own with the same rows as TB7–TB13, and the
  setting that switches between A and B (A by default), kept per device.

**Then (TB15).** The Studio-level monkey of [§9](#checks) on the web target over both layouts: the heap after a forced
collection, the graph view's DOM nodes and listeners, and each step's time at 200 nodes in a layer, for thousands of
steps per run in CI's nightly job.

As built: `node scripts/ui-fuzz.ts --nodes` walks `scripts/ui-perf/nodes-model.ts` (the library opening a TSX
composition; layouts A and B; the layers' rows and the code's lines picked; the graph view's composition and one
layer's boxes picked, dragged, scrubbed, zoomed and marqueed) on a copy of examples/tobs with the layers fixture and a
200-node layer (`scripts/ui-perf/nodes-project.ts`). On top of the fuzzer's own checks (the heap after a forced
collection, the page's memory, frames held, idle work), each checkpoint holds the graph view's elements and event
listeners to a base plus a share per box shown, and each press to its time (bench/ui-perf.json `nodes`). The nightly
job (`.github/workflows/ui-fuzz.yml`, `nodes`) runs 2000 steps; `pnpm ui:check` (the pre-push check when a change
reaches the Studio) runs 60 with the graph view shut, until a pick at 200 boxes answers within a frame: the first
runs held frames 1.4 to 2.1 s on a pick, a drag or a scrub at 200 boxes, and the page's memory past 2 GB while
switching between TSX tabs with the graph open. `test/ui-nodes-model.test.ts` checks, without a browser, that the
layer compiles with no finding and that every testID the model presses is one the Studio writes. The monkey also
found that the web version read a TSX file before its reader had loaded in a project that syncs nothing: the
operations now load it first (web/src/moga.ts).

Quality of life, each in the step whose panel it belongs to: Delete and ⌘D on boxes and rows; ⌘G draws a frame around
the picked boxes; F frames the pick in the graph view; Tab on a picked box opens the add menu with its output as the
input; a wire dropped on empty space opens that menu too, filtered to the nodes that take it; a value scrubbed with
Shift moves in tens and with Alt in tenths; double-click on a box's title renames it; a hover on a refused port says
why before the drop.

## 11. Open

- Whether a node may feed two consumers (allowed above; Houdini allows it, After Effects' shape groups do not).
- Whether `order_nodes` should refuse instead of moving an input up when the order would break.
- Groups of nodes (a collapsed box standing for several, as a component does).

## 12. Proposed — particles and streamlines share one vector field

<a id="vector-field"></a>

_Design for [#1940](https://github.com/HumanHarness/MOGA/issues/1940), FR2 / DP2. Unsupported syntax. No new nodes ship with this decision._

A person changing a swirl should be able to move its particles and redraw its curves by editing one formula.
Today the person supplies a Path, for example `M420 180 A100 100 0 0 1 320 280`, and must recalculate it when the
flow or starting point changes. A particle can already fly from an Emitter through a Solver to Instances (§10).
The proposed layer would share one source of velocities between those particles and a Path.

```tsx
// Design sketch only. The current compiler rejects this layer.
<Layer id="vortex" x={0} y={0}>
  <VectorField id="swirl" vx={(x, y, t) => 180 - y} vy={(x, y, t) => x - 320} />
  <Emitter id="source" x={420} y={180} speed={0} rate={10} life={2} />
  <Solver id="flow" in={ref('source')} field={ref('swirl')} />
  <Ellipse id="dot" w={6} h={6} fill="#f80" />
  <Instances id="drops" in={ref('flow')} of={ref('dot')} />
  <Streamlines
    id="curves"
    field={ref('swirl')}
    seeds={[
      [420, 180],
      [460, 180],
    ]}
  />
  <Trim id="reveal" in={ref('curves')} end={(t) => clamp(t, 0, 1)} each stroke="#fff" strokeWidth={2} />
  <Draw id="draw" in={[ref('reveal'), ref('drops')]} />
  <Output id="out" in={ref('draw')} />
</Layer>
```

### One sample

`F(x, y, t) = (vx, vy)` gives velocity in px/s. Both coordinates are pixels from the layer's local origin, right
and down positive, before layer placement, scaling, rotation and camera projection. The field extends outside the
frame. With a layer starting at 3 s, the sample at composition time 4 s uses local time 1 s. Apply the layer's
time mapping first. A node has no clock of its own. Two particles at the same place and instant get the same pair
regardless of their ages, birth indices or the order of evaluation.

- VectorField produces data only. One or more consumers may read it. Solver keeps its particle input and takes
  at most one field. Streamlines requires exactly one field. Each `field` is a literal `ref` to an earlier
  VectorField in the same Layer. Check the dependency graph including these edges at compile time. Reject missing,
  forward, cyclic, out-of-scope and wrong-type references, including a field wired to Draw, Output or a Path input.
- Require both scalar components. Extend the restricted numeric evaluator with just the three local bindings
  `(x, y, t)` in these two arrows. Allow finite literals, arithmetic, comparisons, conditional expressions and
  pure numeric calls (`sin`, `cos`, `abs`, `min`, `max`, `clamp`). Reject other bindings, particle data,
  randomness, reference reads, property access, loops, assignments and arbitrary JavaScript at compile time.
  Bound each component to 64 expression nodes, counting operands too.
- A zero pair contributes zero velocity. Check both components before any fallback to zero. A non-finite component,
  intermediate position or final velocity fails that consumer for the frame. Return no partial result and report
  the field, consumer, particle index or seed index, local time and step. Never put invalid points into a Path.

### A particle advances through time

Without a field keep today's Solver unchanged, including seeded births, lifetime checks, analytical gravity
and drag and the separate whole-step wind calculation in §10. For a field, let `B(s)` be that same
particle's baseline position at local second `s`, using the requested frame's gravity and drag throughout and
wind on its existing layer-aligned grid. Let `U(s)` be its own velocity, including wind's velocity since birth.
Use the same baseline at every sample, even for a birth between wind steps. Share the wind trajectory across
particles and read it at whole steps through `s` so sampling a midpoint never replays the full gust history.

Integrate only the extra displacement `D` from the field. Start at birth with `D = (0, 0)`. Use explicit midpoint
steps of 1/120 s from birth, shortening the last step to land exactly at the requested local time `T`. Derive
each start from the birth tick and integer step index. This keeps the wind cadence and gives a curved flight
two direction samples per step at a predictable cost. For step start `s` and duration `h`, use

```text
a = F(B(s) + D, s)
m = s + h/2
D = D + h * F(B(m) + D + h*a/2, m)

at T:
  position = B(T) + D
  velocity = U(T) + F(position, T)
```

Here `F(point, time)` passes the two coordinates separately. Sample at the current position even at birth.
Only the field's displacement carries forward. Feeding field velocity back into `U` would accelerate a particle in a uniform
flow. Drag damps the particle's own velocity. A zero field preserves the full baseline, including a gust.

- **P3 ([#1939](https://github.com/HumanHarness/MOGA/issues/1939))** owns birth variation and forces. Preserve its seed choices. Turbulence and attraction in px/s²
  change the particle's own velocity. For position-dependent forces evaluate them at the displaced position at
  the same step and midpoint, advancing their contributions to position and velocity alongside `D`. They never
  change the field seen by other particles or by Streamlines.
- **P1 ([#1937](https://github.com/HumanHarness/MOGA/issues/1937))** reads the final velocity in local px/s for `p.vx`, `p.vy`, alignment and trail. Keep `p.x`,
  `p.y` at birth and leave age and life alone. At zero final speed keep the authored angle and add no particle trail.
- **MB1 ([#1942](https://github.com/HumanHarness/MOGA/issues/1942))** projects the same motion through the moving layer and camera once. A shutter of 180° at 30 fps
  spans 1/60 s, so 120 px/s gives a 2 px streak under identity placement. Never add a second streak for the field
  or duplicate a P1 trail for the same shutter. Respect `motionBlurOff`. A moving camera can still move a stationary point.

### A streamline holds time still

Streamlines returns one Path with separate open subpaths, in literal seed order. Start each at its finite local
`[x, y]`. Take `steps` forward midpoint steps (default 120) of `h = 1/120` s, using the **same** frame time `T`
in both samples. For point `q`, take `a = F(q, T)`, then `b = F(q + h*a/2, T)` and append `q + h*b`.
Keep the magnitude, so twice the speed covers twice the distance in a uniform field. Stop this seed on a zero
sample or a point unchanged by the step. Omit subpaths with no segment. All seeds at rest give an empty Path.
Self-intersection, returning to a seed and leaving the frame do not end the trace. Never join seeds. The usual
stroke and Trim rules apply, including `each` for a simultaneous reveal. No emitter, forces or particle history enter.

### Bounds and replay

Proposed limits are safety budgets, pending profiling. Accept 1–256 seeds and a literal integer step count of
1–1,200. Reject malformed seeds and out-of-range counts at compile time. This caps one Path at 307,200 segments.
Retain the existing newest particle candidates (10,000, raised to 100,000 by #2081). Limit a field-driven particle to 1,200 steps (10 s of
elapsed life). A longer declared life is allowed until a living particle would exceed that age. Then fail the
whole consumer with the requested and allowed step counts. Leave flights without a field unrestricted by this rule.

Before integration, reserve at most 1,000,000 vector samples per composition frame across all consumers, including
repeated placements and shutter samples. Charge two per requested step per seed, and two per particle step plus
one final sample per living particle. Count a partial step as one. Use checked arithmetic. Reserve worst case even
on a cache hit or early stop. On overflow or excess, fail the frame before tracing, naming the consumer in document
order, required count and limit. For example two 256-seed, 1,200-step requests need 1,228,800 samples and fail.

Rebuild from birth or seed on a direct seek. Never reuse the previous displayed frame as an initial condition.
Any cache must reproduce cold evaluation after edits to the field, seeds, timing or solver inputs. Fixed steps
make the sample times independent of playback direction, skipped frames and preview frame rate.

### Acceptance after implementation

Use the first particle born at 0 s at `(420, 180)`, life 2 s, zero launch speed, no forces, one matching seed,
120 trace steps and `T = 1` s. Compare each coordinate to 0.001 px and each velocity component to 0.001 px/s.
These are predicted results.

| Field in px/s                            | Particle position and final velocity                    | Streamline at T                                         |
| ---------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------- |
| Uniform `(120, 0)`                       | `(540, 180)`, `(120, 0)`                                | Straight right to `(540, 180)`                          |
| Swirl `(180-y, x-320)`                   | `(374.029, 264.148)`, `(-84.148, 54.029)`               | Clockwise from the right, same endpoint, radius ≈100 px |
| Zero `(0, 0)`                            | `(420, 180)`, `(0, 0)`                                  | Empty, no dot                                           |
| `(120, 0)` before 0.5 s, then `(0, 120)` | Turns at `(480, 180)`, ends at `(480, 240)`, `(0, 120)` | Straight down from the seed to `(420, 300)`             |

For a moving baseline with the uniform field, launch at an actual `(30, 0)` px/s with gravity 60 px/s² and
no drag or wind. Expect `(570, 210)` and `(150, 60)`. The streamline still ends at `(540, 180)`.

**Existing checks.** The format test `particles_are_worked_out_exactly_and_drawn_by_instances` compiles
[the fountain](../../engine/fixture/source/particles.tsx), checks 121 living particles at 2 s and 144 at 4 s
and checks placement on replay. [Wind tests](../../engine/tests/wind.rs) cover gusts, drag, edits and long flights.

**Future checks.** Compare positions, velocities and subpaths on direct, sequential and reverse seeks, including
a partial step and a layer starting at 3 s. Test each limit at and one past it, invalid references, non-finite
math and zero velocity at a midpoint. With opaque white 2 px strokes on black and particles hidden, the turning
case must light pixel `(420, 220)` and leave `(460, 180)` dark. Half Trim stops at `(420, 240)`. With only a
6 px particle born at zero visible, light `(480, 240)` and leave `(420, 220)` dark. Compare a separate shared-field
example against those samples. Render the unchanged fountain before and after, including a zero-field variant,
and require identical frames at 0, 1, 2 and 3 s. Repeat with a gust to guard the wind path.
