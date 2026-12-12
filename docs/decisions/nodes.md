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

| Kind      | Written                            | Keyframes                   | Expression `(t) =>` | Widget                                       | Operations                                                         |
| --------- | ---------------------------------- | --------------------------- | ------------------- | -------------------------------------------- | ------------------------------------------------------------------ |
| Number    | `rotate={12}`                      | yes, interpolated           | yes                 | scrub field (drag, Shift ×10, click to type) | `set_param`, keyframe operations, `set_expression`                 |
| Integer   | `count={8}`                        | yes, rounded per frame      | yes                 | scrub field, whole steps                     | as Number                                                          |
| Pair      | `x={0} y={0}`, `w={84} h={84}`     | yes, each half its own list | yes, each half      | two scrub fields                             | as Number, per half                                                |
| Colour    | `fill="#f5a524"`, a token          | yes, interpolated in OKLab  | yes                 | swatch, hex, tokens                          | as Number                                                          |
| Optional  | `fill` left out (a path, no fill)  | only while set              | no                  | swatch with 无填充 / ＋填充                  | `set_param { value: null }` removes it; it must not have keyframes |
| Text      | `text="新品发布"`                  | yes, held (no in-between)   | yes                 | text field                                   | as Number; eases are always hold                                   |
| Choice    | `blend="add"`                      | no                          | no                  | select                                       | `set_param`                                                        |
| Switch    | `show={false}`                     | no                          | no                  | eye, switch                                  | `set_layers`, `set_param`                                          |
| Reference | `in={[ref("a")]}`, `of={ref("b")}` | no                          | no                  | chips with ×, wires                          | `link_nodes`, `unlink_nodes`                                       |
| Source    | `src="media/run.mp4"`              | no                          | no                  | media picker                                 | `replace_media`                                                    |

Keyframe operations are the timeline's: `set_param { t }` (add, change, remove, split), `move_keyframes`,
`delete_keyframes`, `ease_keyframes`, `paste_keyframes`. A kind without keyframes shows no ◇ in any view, and its
timeline row is drawn dashed.

## 3. Layers

<a id="layers"></a>

| Layer        | Tag                          | Initial state | Sections in the timeline and panel | Nodes it may hold               |
| ------------ | ---------------------------- | ------------- | ---------------------------------- | ------------------------------- |
| Generic      | `Layer`                      | vector        | 内容, 效果, 变换                   | every vector node, every effect |
| Text         | `Text`                       | vector        | 文字, 效果, 变换                   | effects                         |
| Image        | `Image`                      | pixel         | 效果, 变换 (source not keyed)      | effects                         |
| Video        | `Video`                      | pixel         | 效果, 变换, 音频                   | effects                         |
| Composition  | its import's tag (`<Intro>`) | pixel         | 效果, 变换, its own parameters     | effects                         |
| Audio        | `Audio`                      | sound         | 音频                               | none in 1.0                     |
| Adjustment   | an image effect at the top   | none          | that effect's values, `to`         | none (it is the effect)         |
| Null, Camera | `Null`, `Camera`             | none          | 变换 (a camera: its lens too)      | none                            |

Every layer with a picture has the transform `x`, `y`, `scale`, `rotate`, `opacity` (keyable) and `blend` (choice),
and `start`, `duration` (timing, changed by the timeline's operations).

## 4. Nodes

<a id="node-catalogue"></a>

Each node: its stage, its inputs (port, type, how many, ordered or not), what it outputs, and its values. A port takes
only its type; `Path` is an outline with no paint, `Vector` paint that is still sharp at any size, `Pixel` a picture,
`Points` particles.

| Node                        | Stage       | Inputs                                                     | Output                            | Values (all keyable unless marked)                                          |
| --------------------------- | ----------- | ---------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------------------- |
| `Rect`                      | 1           | none                                                       | Path; with `fill`/`stroke` Vector | `w h`, `radius`, `x y`, `rotate`, `fill`?, `stroke`?, `strokeWidth`         |
| `Ellipse`                   | 1           | none                                                       | as `Rect`                         | `w h`, `x y`, `fill`?, `stroke`?, `strokeWidth`                             |
| `Polygon`, `Star`           | 1           | none                                                       | as `Rect`                         | `sides` / `points` (integer), `radius`, `inner`, `x y`, paint               |
| `Path`                      | 1           | none                                                       | as `Rect`                         | `d` (text, held), `x y`, paint                                              |
| `Text`                      | 1           | none                                                       | Vector                            | `text` (held), `size`, `font` (choice), `x y`, `fill`, per-unit expressions |
| `Union`, `Intersect`, `Xor` | 1           | `in`: Path, 1 or more, unordered                           | Path; with `fill` Vector          | `x y`, `rotate`, `fill`?                                                    |
| `Subtract`                  | 1           | `in`: Path, 2 or more, ordered (the first minus the rest)  | as `Union`                        | as `Union`                                                                  |
| `Morph`                     | 1           | `in`: Path, exactly 2, ordered                             | Path; with `fill` Vector          | `progress`, `fill`?                                                         |
| `Trim`                      | 1           | `in`: Path, exactly 1                                      | Path; with `stroke` Vector        | `start`, `end`, `offset`, `stroke`?                                         |
| `Repeat`                    | 1           | `in`: Vector, 1 or more, ordered (stacking in each copy)   | Vector                            | `count` (integer), `gap`, `columns` (integer), `x y`                        |
| `Row`, `Column`             | 1           | `in`: Vector, 1 or more, ordered (along the axis)          | Vector                            | `gap`, `padding`, `align` (choice), `fill`?                                 |
| `Emitter`                   | 1           | none                                                       | Points                            | `rate`, `seed` (integer, not keyed), `x y`, `spread`                        |
| `Solver`                    | 1           | `in`: Points, exactly 1                                    | Points                            | `gravity`, `drag`, `step` (choice, not keyed)                               |
| `Instances`                 | 1           | `in`: Points, exactly 1; `of`: Vector, exactly 1           | Vector                            | `scale`                                                                     |
| Draw                        | 1, implicit | every stage-1 node no other node takes, ordered by source  | Vector                            | none                                                                        |
| Rasterize                   | 2, implicit | Draw                                                       | Pixel                             | none                                                                        |
| `Shader` generator          | 3           | none (first node of a `Layer`)                             | Pixel                             | its declared uniforms                                                       |
| `Grade`                     | 3           | the picture before                                         | Pixel                             | `exposure`, `contrast`, `saturation`, `temperature`, `lut` (source)         |
| `Blur`, `Glow`, `Shadow`    | 3           | the picture before                                         | Pixel                             | `radius` / `blur`, `color`, `y`, `opacity`                                  |
| `Displace`                  | 3           | the picture before; `map`: Pixel, exactly 1 (a node above) | Pixel                             | `amount`                                                                    |
| `Shader` filter             | 3           | the picture before                                         | Pixel                             | its declared uniforms                                                       |

A layer's transform, track matte and blend (stages 4 to 6) are the layer's own values, not nodes
([layers and nodes](tsx-expressions.md#layers-and-nodes)).

## 5. Lint: what stops a layer from drawing

<a id="lint"></a>

The same checks run on a file an agent wrote, on every operation's result, and in the Studio as the person works. An
**error** in a layer's graph stops that layer from drawing, and only that layer: the rest of the composition draws.
An error on one attribute only (a value of the wrong kind, out of range) makes that attribute fall back to its default,
as [when a reference breaks](tsx-expressions.md#when-a-reference-breaks) says; only a parse error, a version the
Studio does not know, or a file it cannot export fail the whole file. A **warning** draws.

| Code               | When                                                                                                                                        | Severity                | Says                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------- |
| `node-stage`       | a node in a layer whose initial state does not have its stage (`<Video><Union>`) or after a later stage (`<Layer><Glow /><Rect /></Layer>`) | error                   | where it goes                                                          |
| `node-type`        | a reference into a port of another type (a Vector into `Union.in`)                                                                          | error                   | the port's type, the node's output, and the fix (add or remove a fill) |
| `node-arity`       | a port with fewer or more inputs than it takes (`Morph` with one Path)                                                                      | error                   | how many it takes                                                      |
| `node-missing`     | a reference to an id that is not a node of this layer                                                                                       | error                   | the id; the nearest id of the layer                                    |
| `node-cross-layer` | a reference to a node of another layer                                                                                                      | error                   | a picture never crosses layers; use a composition or a matte           |
| `node-cycle`       | references that loop                                                                                                                        | error                   | the loop, in order                                                     |
| `node-order`       | an input written below the node that takes it                                                                                               | error                   | move it up; the Studio's writes never do this                          |
| `id-duplicate`     | two layers or nodes of one composition with one id                                                                                          | error                   | both lines                                                             |
| `layer-holds`      | a layer inside a layer (`<Layer><Video /></Layer>`)                                                                                         | error                   | several pictures together are a composition                            |
| `draws-nothing`    | a Path reaches Draw with no fill or stroke                                                                                                  | warning                 | give it a fill, or take it into a path operation                       |
| `unused`           | Points nobody takes, a node every input of which is missing                                                                                 | warning                 | connect it or delete it                                                |
| `value-kind`       | a value of the wrong kind, keyframes on a value without them                                                                                | error on that attribute | the kind it takes; the attribute uses its default                      |
| `value-range`      | out of range (`count={-1}`)                                                                                                                 | error on that attribute | the range                                                              |

A layer with an error is shown as such everywhere: its timeline bar striped with the error colour and a mark, its row
and its node's box with the message on hover, the code panel's line, and nothing of it in the frame. Fixing it (by any
of the operations below, by undo, or by an agent's write) draws it again on the next frame.

## 6. Actions and operations

<a id="actions"></a>

What a person does, where, and the one operation it sends when the hand lets go. Every operation also comes from the CLI,
MCP and HTTP. `T` timeline, `P` parameter panel, `G` graph view, `A` an agent's TSX.

| Action                                     | Where     | Operation                                                    | Refused when (says why)                                                                 | Monkey's values               |
| ------------------------------------------ | --------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ----------------------------- |
| New layer (text, shape, adjustment)        | T         | `add_elements`                                               | as the timeline                                                                         | kind, playhead                |
| Add a node (内容 ＋, 效果 ＋, graph ＋)    | T P G     | `add_nodes { element, kind, after?, values? }`               | the layer's initial state lacks the stage; a locked layer                               | kind of the layer's catalogue |
| Delete nodes                               | T P G     | `delete_nodes { element, nodes }`                            | locked                                                                                  | 1–3 nodes                     |
| Rename a node                              | T P G     | `rename_node { element, node, to }`                          | taken id; references to it are renamed in the same write                                | name                          |
| Connect (drag an output onto an input)     | G         | `link_nodes { element, from, to, port, at? }`                | `node-type`, `node-cycle`, `node-arity` (a single port is replaced, not refused)        | a pair, a port                |
| Disconnect (× on a chip, Delete on a wire) | P G T     | `unlink_nodes { element, from, to, port }`                   |                                                                                         | a wire                        |
| Drop onto Draw (draw it directly)          | G         | `unlink_nodes` for each of its consumers                     |                                                                                         | a node                        |
| Reorder stacking or the effect chain       | T P G     | `order_nodes { element, nodes, before? }`                    | an input would come after its consumer (the write moves it instead)                     | a node, a place               |
| Set a value (scrub, type, swatch, choice)  | T P G A   | `set_param { element, node?, name, value, t? }`              | `value-kind`, `value-range`; locked                                                     | value of the kind             |
| Start keyframes, add or remove one (◇)     | T P G     | `set_param { t }`, `set_param { t, remove }`                 | a kind without keyframes                                                                | prop                          |
| Move, delete, ease, paste keyframes        | T P       | the timeline's keyframe operations, with `node?`             | as the timeline                                                                         | as the timeline               |
| Remove a fill (make a path) / add one      | P G       | `set_param { value: null }` / `{ value }`                    | the fill has keyframes; the node's consumers would no longer take its type (says which) | node                          |
| Set several layers' transform at once      | P (multi) | `transform_elements` or `set_param` per layer, one write     | a locked layer                                                                          | Δ, layers                     |
| Move a box                                 | G         | `place_nodes { composition, element, at }` (graph.json only) |                                                                                         | Δx, Δy                        |
| Draw, move, resize, rename, delete a frame | G         | `place_nodes { frames }` (graph.json only)                   |                                                                                         | a rect, a title               |
| Tidy the graph                             | G         | `place_nodes` for every box                                  |                                                                                         |                               |
| Write the TSX                              | A         | the file, through the [TSX format](tsx-format.md)            | parse error (the whole file)                                                            | the fixture files, mutated    |
| Undo, redo                                 | all       | `undo`, `redo`                                               |                                                                                         |                               |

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
| Several   | “n 个图层” with a chip each; only the transform they share, 混合 where they differ; a drag adds the same amount to each, typing sets each to it | “one graph at a time”: a chip per layer picks which                   |
| One node  | layer › node, kind, output type; its inputs as chips, its values, its upstream nodes, its place in the stacking                                 | the layer's graph, the node's box marked                              |
| Keyframes | n keyframes: value, time (one), ease for all; delete, go to                                                                                     | unchanged                                                             |
| One wire  | unchanged                                                                                                                                       | the wire marked; Delete disconnects                                   |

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
- `N5` Draw's inputs are exactly the stage-1 nodes no other node takes, in source order.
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
  and must fail. `formal/node-lint/`: operations and agent writes over a small graph, checking `N1`–`N5` and `N8` (an
  error stays inside its layer).
- **Studio tests.** Each state of [§7](#states) in `studio/test/`, light and dark.

## 10. Open

- Whether a node may feed two consumers (allowed above; Houdini allows it, After Effects' shape groups do not).
- Whether `order_nodes` should refuse instead of moving an input up when the order would break.
- Groups of nodes (a collapsed box standing for several, as a component does).
