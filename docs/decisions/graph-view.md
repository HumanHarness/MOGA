# The graph view: how data flows, beside the parameter panel

Status: **decided 2026-12-13 by VeReach; reading and writing built (nodes.md TB10, TB11).** Part of MOGA 1.0
([what 1.0 takes](gpu-engine.md#moga-100-what-it-takes-desktop-and-web-phones-later), item 9). Borrowed from Caddis's
node-based procedural rendering, with one difference: the source stays TSX, and the graph is a view of it.

## Why two views

- **The parameter panel** ([parameters a person can tune](gpu-engine.md#parameters-a-person-can-tune-in-what-an-ai-wrote-accepted-not-built))
  shows the few values an effect exposes, as sliders and swatches: the quick way to tune what an AI wrote.
- **The graph view** (节点图) shows how the effect is built: each layer a box, each reference a wire, and inside each layer its own graph of nodes. It is the
  lower level, for changing a key step inside, the way one sometimes edits an expression and sometimes only the values
  it reads.

The timeline owns when (an element's time range and keyframes); the graph owns how data flows, as in Caddis. Every node,
value kind, operation, lint error and panel state is listed in [nodes](nodes.md) (proposed).

## What the graph shows

Two levels, as the [layers and nodes](tsx-expressions.md#layers-and-nodes) decision has them
([prototype](https://claude.ai/artifact/SGF3iTnNSEa8nNeiaXr27V)):

- **A layer's graph** (shown for the selected layer), laid out freely: the [stages](tsx-expressions.md#layers-and-nodes) are not drawn as bands, the ports' types keep them (a box goes anywhere; a [node section](#node-sections) can surround related boxes). In the vector part it fans in: each shape feeds the boolean, copy or layout node that holds it, and every top-level node feeds the layer's Draw node, whose inputs are listed in stacking order. The pixel part is a chain of effects, with side inputs above their effect. Typed ports: a wire goes only where its type fits ([node kinds](tsx-expressions.md#layers-and-nodes)).
- **The composition's graph**: each layer a box, in stacking order, with the references that cross layers: `prop`
  (a Null as a controller), `parent`, `matte`, an adjustment's `to`, a sound's `level`. No picture wires, since no
  picture crosses layers but a matte.

| In the TSX                                                      | In the graph                                                                                  |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| A layer or a node with an id                                    | a box titled by its id, with its kind's icon                                                  |
| `in={[ref("a"), ref("b")]}`, `ref("a")` as a whole value        | a wire from each output to that input; wires carry no values                                  |
| `ref`, `prop`, `size` inside an expression                      | a wire marked "through expression"                                                            |
| A literal                                                       | a value on the input, dragged as in the panel                                                 |
| Keyframes                                                       | marks on the input; opened, the curve                                                         |
| An expression                                                   | one line of formula beside the input; it may be opened as a read-only graph of its operations |
| A region (a layer; inside it a `Repeat`, `Instances`, `Solver`) | a region drawn around them                                                                    |
| `<Draw in={[ref…]} />`, `<Output in={ref…} />`                  | the Draw and Output boxes, written like any node; Draw's list is the stacking, top last       |
| A layer's nodes                                                 | its own graph, opened from its box                                                            |
| `matte={ref(…)}`, an adjustment's `to`                          | wires, as any reference                                                                       |
| A layer group (`<Group>`)                                       | No box or wire                                                                                |
| An instance of a component                                      | a folded box; double-click opens the component's own graph                                    |

The rules a file keeps so this is always possible (literal ids, typed outputs, regions, `when` for a switch) are in
[tsx-expressions](tsx-expressions.md#references-one-way-to-name-another-element) and [layers and nodes](tsx-expressions.md#layers-and-nodes).

## How an edit in the graph is written back

Every gesture is one of a few edits to the tree, written back through the source spans and printed in the canonical
layout ([tsx-format](tsx-format.md#recommend): every write is printed canonically, comments and order kept). One
gesture is one step of undo; dragging a value previews the compiled value without parsing again and writes the source
once, when it is let go.

- **Drag a value, change a colour**: the literal's span (built).
- **Connect a wire to an input**: its value becomes `ref("src")` or `ref("src").out`. Over keyframes, the person is
  asked first whether to drop them.
- **Disconnect a wire**: the input takes the value it had at the playhead, so the picture does not jump.
- **Add an element**: inserted in its container, just before its first downstream element; a drawn element goes where
  the person put it in the stacking lane, since the order of drawn elements is the stacking order. Its id is its
  kind's name with the next free number (`noise1`, `noise2`).
- **Delete an element**: removed; every reference to it is cut as above, and the person is told which.
- **Rename an id**: one edit that renames the element, every `ref`, `prop` and `size` naming it, and its key in the
  layout file. In live sync a rename is a removal and an addition, so an edit another device makes to the old id at the
  same time is dropped, and the person is told (as sync tells of any dropped change).
- **Pack a selection**: a new component file takes the selected elements; wires crossing the boundary become its
  parameters.
- **Edit an expression**: that attribute's text, compiled again.

## Where the boxes sit

Beside the composition, in `compositions/<name>.graph.json`:
`{ "boxes": { "spine": [120, 80] }, "collapsed": [] }`, keyed by element id, never in the TSX.

- An agent neither needs nor should move boxes, and a moved box in the TSX would be a source change to sync and merge.
- It syncs with the project like any JSON file, merged by key (`core/sync-patch.ts`), so two devices moving different
  boxes both keep their moves.
- Without it the graph is laid out in layers automatically; losing it loses no content. A rename moves its key, ids
  that are gone are dropped on save, and a new box without a place goes to the right of what feeds it.
- As built (`core/node-places.ts`): `{ "layers": { "<layer id>": { "nodes": {…}, "frames": [] } }, "composition":
  { "nodes": {…}, "frames": [] } }`. `layers` holds each layer's graph; `composition` holds the composition's own
  graph (its layers as boxes, and the notes, node sections and markers written straight in the `<Composition>`), apart
  from the layers so that no layer id can stand for it. `place_nodes` with `layer: null` writes there. Every write of
  the file keeps it to the composition's children (a renamed note keeps its place, a deleted one loses it), but makes
  no place up: the graph view lays out what has none.

## How the graph looks and is handled

Decided 2026-12-14 by VeReach from the [prototype](https://claude.ai/artifact/7eE8P9Cf2aB8umfa4da8EM):

- Boxes have an 8 corner radius and a coloured header, as in Blender.
- An input that takes several wires is one port with a count beside it, not one port per wire.
- A port's colour and its shape both say its type (Path a circle, Vector a diamond, Pixel a square), so the type
  reads without colour too.
- A port says in plain words what it is for when a hand rests on it (_added 2026-12-19_, VeReach: a person should not
  need to understand nodes first). An input says what the step takes there (`in` what it works on, `of` what it
  follows, `map` what drives its values) and of what kind (a shape, a position and direction, a picture, particles).
  An output says what it gives and to drag a wire from it to the next step's `in`. Enforced by: `inWords` and
  `outWords` in `studio/features/graph-ports.tsx`; `studio/test/graph-port-words.test.tsx`.
- A node section's title is a chip above its area, on its own background colour so it reads well; the area itself has no
  coloured header. A long title is cut in the middle (`ring …spark`), and the chip keeps its size on screen as the
  graph zooms out, so node sections can be found from far away.
- A node section is picked and dragged as a whole, as in FigJam: by its title chip or by any empty part of its area. A press on a
  box or wire inside it goes to that box or wire. Only a picked node section shows its four corner handles, and each one
  resizes it.
- The canvas follows the system's light or dark theme.
- Handling: K or ctrl+right-drag cuts every wire the stroke crosses; right-click an output to wire it to a box and
  then one of its inputs; a wire dropped on empty space offers boxes that take it; drag on empty space box-selects
  (shift adds, ctrl/⌘ toggles); space-drag pans; F fits; ctrl/⌘+G creates a node section around the
  picked boxes; N adds a note. Built (issue 1246): a box drawn on empty space picks what it touches, Shift adds and
  ⌘/Ctrl toggles a box pressed, Space held or the hand button pans, the picked boxes move together in one place_nodes,
  and an output's right-click menu lists each box and input that takes it.
  An effect's box let go over a wire of the chain from Draw to Output goes into the chain there, after the picture the
  wire comes from, as Blender and Nuke splice a node dropped on a wire: the wire lights up while it would take it, and
  the move is one `write_tsx_nodes` `order` edit with `after` (`core/node-edits.ts` chainAfter), so a person reorders
  effects without cutting and drawing wires.
- Several layers (issue 1243, nodes.md TB13). In the composition's graph a box drawn on empty space picks the layers it
  touches, and Shift or ⌘/Ctrl on a layer adds it or takes it out (the same keys on a layer's row in the layer list);
  a press alone still opens a layer's graph. The composition's graph stays open on them, the picked boxes marked. The
  layer list's header then reads “n 个图层” with a chip per layer (pressed, that layer alone; its × takes it out) and
  only the transform they all write as a plain number (x, y, rotate, scale, opacity), 混合 where they differ. A drag
  adds the same amount to each and a number typed sets each to it; either is one `set_tsx_attrs`, so the layers move
  in one write and one undo.
- A layer's parent and matte (VeReach, 2026-12-14) are said inside its box in the composition's graph, each a chip
  that opens a list: 无 and every other layer, the one now checked. A layer that can't be chosen, such as a parent that
  would make a loop, says why and is greyed out. Choosing one writes one `set_tsx_attr`. A wire drawn from a layer's dot does the
  same. Anything set by a wire can also be set by pressing and choosing.
- The node search (VeReach, 2026-12-14), like Ctrl/⌘+K for a layer's graph. It opens where a wire from an output is let
  go on empty space, where empty space is right-clicked, from the + button, and with Shift+A over the graph. Opened
  from a wire, it lists only the new kinds that take that output (the core's `addNode` decides, so nothing listed is
  refused) and every input of a node already there that takes it. Choosing a new kind writes it taking the output and
  puts it where the wire was let go; choosing an input writes the wire. Opened elsewhere, it lists every kind (one that
  takes others takes the node picked, or says what it needs) and the nodes in the graph, to go to. Words narrow it by
  kind, id, input and type; chips narrow it by the type a row gives out (Path, Vector, Pixel, Points) and by new or
  already there. It replaces the add row. The effects a person adds most (`Blur`, `Glow`, `Shadow`, `Grade`) are listed
  too, each with a line saying what it does (发光：让画面向外晕开光), found by those words as well as by its kind: the core writes
  one into the chain between Draw and Output, after the picture picked (Draw or an effect) or at the chain's end, and what
  took that picture takes it instead. `Displace` is left out until the search can ask for its map. Every kind listed
  carries such a line (路径、变形、修剪、发射器…), and a kind that takes several (a Subtract, a Morph) takes the boxes
  picked, so two shapes box-selected become one Subtract in one step. `Units` and `Instances` are left out: each names a
  second node in `of`, which only a wire gives. A particle node added is never put in Draw's list: only an `Instances`
  draws particles.
- A layer's effects without the graph (VeReach, 2026-12-19). A layer's row in the tab column has a wand that opens the
  palette on its 效果 chip: effects ready to add (`core/effect-presets.ts`: blurs, glows, shadows and colour looks, each
  one of the four effects with its values set), searched by name, what it does and the effect's kind, as the node search
  searches nodes. The palette's own search finds them too. Enter adds the one highlighted to the wand's layer, else to
  each layer picked (tab column, timeline or graph); a layer that cannot take a picture effect (a sound, a
  generic layer missing Draw or Output) is skipped, and one notice says how many were added and which were not. Each add is
  written as the node search writes it (`addKind`), at the end of the chain before Output; with one layer its row opens,
  so its values open under the layer. Each card shows what its effect does: one sample picture drawn by the engine
  (`scripts/effect-previews.ts`), its left half as it is and its right half with the effect, drawn again whenever a
  preset's values change (the test fails until it is). A card is also dragged (2026-12-20): the palette steps aside as
  the drag starts and the card goes on the layer it is let go on, its row in the tab column, its lane in the timeline or
  what is drawn under the hand in the preview (the innermost element there that takes it); let go over nothing, or
  Escape, and the palette is back. For that the palette is a layer of the window (an `Overlay`), not a dialog: a drag
  stays in the root view it started in (nsh `core/drag.rs`) and a dialog is a root view of its own. nsh tells a source
  nothing when a drag starts or ends, so the start is read from the destinations' `canDrop` and the end from the hand
  leaving every destination, the palette's backdrop being one that fills the window (model-checked:
  `formal/effect-drag`). A layer pressed in the row under the cards takes the highlighted one. Each place shows, while
  the card is over it, what letting go does (VeReach, 2026-12-20): the row or the lane is filled in the primary colour
  where the card goes and in the destructive one where it cannot, the preview outlines what is under the hand, and the
  chip under the hand says 加到 badge, why it cannot (music 不支持画面效果), or over nothing that letting go cancels.
  A layer's graph takes a card too: let go on a wire of the chain from Draw to Output, it goes into the chain there in
  one write, the wire lit with a + on it as a box held over a wire is; elsewhere on the graph, at the chain's end.
  Enforced by: `studio/features/palette-effects.ts`, `studio/features/effect-aim.ts`,
  `studio/features/effect-drop-cue.tsx`, `studio/features/graph-effect-drop.ts`,
  `studio/features/palette-effect-targets.tsx`, `studio/features/preview-effect-drop.ts`;
  `test/effect-presets.test.ts`; `studio/test/palette-effects.test.tsx`, `studio/test/graph-effect-drop.test.tsx`;
  `formal/effect-drag`.
- On a standalone `<Text>`, adding the first Blur, Glow, Shadow or Grade writes a `<Layer>` with the same id, timing,
  switches and transform. It draws one editable Text node with the original words, styling and animator. Draw feeds
  the effect and Output shows it. A second drop on the glyphs adds to the same chain. One undo restores the standalone
  text. Removing the last effect leaves the layer and its drawing available for further edits. See
  `formal/text-effects`, `test/text-effects-monkey.test.ts` and `studio/test/text-effects.test.tsx`.
- A `<Video>` or an `<Image>` takes these effects as it is ([#2660](https://github.com/HumanHarness/MOGA/issues/2660),
  [nodes](nodes.md#picture-effects)): they are written in it in the order they run, and its rows in the tab column hold them beside
  its sound effects. A video's row has two buttons: the wand adds picture effects, the sound wave sound effects.
  With no effect its graph is its two fixed cards, the Log setting and the colour space transform. With one it is the
  chain, from a box for the layer itself, which shows those settings and opens the layer's values, through each effect
  to `Output`; a box moves in the chain by a drop on a wire as in any layer. Its effects are saved and exported as a
  preset from its row's menu. See `studio/test/picture-effects.test.tsx`.
- A composition or component placed in another (`<Card />`, what `nest_elements` writes among them) takes these effects
  the same way (#2726). It has no children to hold a chain, so the first effect writes a `<Layer>` with its id, times,
  switches and transform around one node that draws it, `<id>-comp`. That node keeps the component's parameters, also
  one named as a switch is (`label`), its speed and its box. Its sounds stay where they were and play once: the copy a
  Shadow or a Glow draws is seen, not heard (`engine/format/src/sounds.rs`). An effect chosen in the palette goes on
  what was picked last, on the timeline, the frame or here (`newestPick` in `studio/features/tsx-picked.ts`). See
  `test/effect-presets.test.ts` and `studio/test/nested-effect.test.tsx`.
- A layer of 200 nodes (TB15's monkey, 2026-12-14). A layer's graph is made once per change and shared by every reader,
  and every node's state comes from one pass (`statesOf`), not a scan per node. Boxes and wire labels more than a view
  away are not made, like a map that loads only the tiles near the screen: 200 boxes were about 6,900 elements, now
  about 330 at 100% and about 1,000 at the 25% floor, so no further level of detail is needed yet. The wire canvas is
  the view's size and is drawn shifted, not one as big as the whole graph, which held hundreds of MB. A pick went from
  about 2 s to about 0.2 s on a software GPU, and the monkey's memory stays under 0.8 GB.
- Two layouts (issue 1244, nodes.md TB14). In layout A, the default, a composition in TSX's layers, nodes and values
  are under the preview's tabs. The switch at the head of those rows moves them to layout B: the properties panel (属性),
  a column of its own at the right with the same rows, the several-layers header included, and the tab column keeps
  only its tabs. The choice is kept on the device (`moga.tabs`). With B on and the panel closed, the rows go back under
  the tabs, so they are never nowhere.

- Layout (L) preserves node section membership. With nothing picked, it lays out each node section's boxes first,
  then places the whole area alongside the remaining boxes. Selecting a node section limits layout to its contents.
  Selecting boxes limits layout to those boxes. Notes follow the boxes they are about.
- The source is one switch away: the preview panel switches between the picture and the composition's TSX. Picking a
  layer, a box or a node section highlights its lines, and picking a line picks what it writes.

## Notes in the graph

A note is a `Note` element in the TSX ([TSX format](tsx-format.md)), not side data: the composition is the whole
project, so an agent writes notes as it writes elements, and a person sees them in the graph. A note is not drawn and
nothing can refer to it.

Each note is its own element. A note says which boxes it explains with `about={[ref("draw"), ref("glow")]}` (or one `ref`). `about` is not a data
input: nothing reads it to draw. A note in a layer can be about that layer's elements; a note at the composition's top
can be about its layers. Rename and delete keep `about` in step. A new note with `about` is written into the TSX just before the first element
it is about, so it reads next to them in the source; a note about nothing goes after the layer's elements and before
its `Draw`. Later writes leave a note where it is, beside the element after it. The graph draws a dashed line from the note to each
box it is about, and laying out puts the note above them. Where a note sits is kept with the boxes' places in
`<name>.graph.json`.

<a id="groups-in-the-tsx"></a>

## Node sections

A **node section** (节点分区) lets a person or an agent name related boxes without moving them in the source tree.
The TSX stores its title and members (VeReach, 2026-12-14).

```tsx
<Section id="badge-shape" title="徽章形状" of={[ref('ring'), ref('hole')]} />
```

Inside a layer, `of` names its nodes. At composition level, it names layers. A new node section goes just above
its first member. Renaming or deleting a member updates `of`. Nothing can take the node section as an input.
Its geometry lives in `<name>.graph.json` under the existing key `frames`, keyed by the node section's id.

**Naming decision (2026-12-19, [#2015](https://github.com/HumanHarness/MOGA/issues/2015)).**
“Node section” names the graph annotation and “layer group” names the timeline folder. “Node group” would suggest
the graph has the same containment rules as the timeline. Reserve “frame” for a video image. Using it for an area
would make instructions about frames and keyframes ambiguous. The tags and stored keys stay unchanged.

Built (issue 1252): the composition's graph draws what is written straight in the composition. A note sits under
the first layer it is about, a node section surrounds the layers it names; neither has a place of its own there, since
the composition's layers are laid out each time. A note's dot binds layers as in a layer's graph; a node section's dot takes
a layer in or out of `of`; its chip renames and deletes it.

## Presets: a layer's graph to reuse and share

A preset is one `Layer` saved as its own file, `presets/<name>.layer.tsx`, so it can be imported into another
composition or shared on the market as it is. It declares what it needs from outside with `takes`, written as a
`Layer` attribute, for example `takes={{ in: 'Pixel' }}`; a preset that draws by itself leaves `takes` out. That is
what decides where it applies: a preset that takes `Pixel` applies to a layer that has a picture to hand it, one
without `takes` applies anywhere. Its notes come with it. Saving a layer as a preset and applying one go through the
same TSX writes as any other edit, and the engine checks `takes` when the preset is applied. The format, its ports
and the `list_presets`, `save_preset` and `apply_preset` ops are in [tsx-format.md](tsx-format.md#presets).

In the graph, the bookmark button opens a row under the toolbar: a name field (letters, digits, `-` and `_`, as the
file name), a toggle to save only the layer's effects (its picture is then what the preset takes), and a save button
that turns into replace when the name is taken. Below it each preset in the project is listed with the ports it takes
and an apply button, which is off where it doesn't fit; when a port could take more than one of the layer's nodes,
chips choose which. Applying writes the preset's nodes into the layer (ids that are taken get a `-2`, and the row says
so) and wires the layer's output to the last of them. Each listed preset also has a button that exports it as a file.

A preset is made without the graph open too (2026-12-26, [#2978](https://github.com/HumanHarness/MOGA/issues/2978)): a
`<Layer>` row's right-click menu has 导出预设… and 存成预设… beside 导出图层…. Both open one dialog: the preset's name, the
whole node graph or, when the layer has effects, only those, and a line saying which is which: a layer is placed in a
composition, a preset is applied to a layer. A preset imported in a package is listed with the project's own, by its
name and its package's.

## Open

- Point sets, fields, `Instances` and the Solver's elements (`Emitter`, `Advect`, `Kill`) come after 1.0 with the
  point-set type; until then the graph shows the elements 1.0 has, and wires between them.
- How the Solver keeps its checkpoints (memory, then the bake store, keyed by the Solver segment's hash) is the engine
  work's to settle.

### Shared controls in a composition

Choose **控件** in the composition graph, or on a Null in Preview. Drag a control name to a property on a later element.
Select the wire to change a range or edit the formula. Dropping a second number on an occupied input opens a sum for editing.
The input owns that one expression. Cutting it keeps the sampled value and leaves all source keys intact.

```tsx
<Null id="rig" controls={{
  turn: {type: "number", default: 18, min: -60, max: 60},
  bias: {type: "number", default: -12},
  accent: {type: "color", default: "#ed7357"},
  autoBlink: {type: "boolean", default: true}
}} turn={[{at: 0, value: 18}, {at: 1, value: 24}]} />
<Kiko id="kiko" yaw={t => prop("rig","turn")} blink={prop("rig","autoBlink")} />
<Kiko id="twin" yaw={t => prop("rig","turn") + prop("rig","bias")} glassesColor={prop("rig","accent")} />
```

The in-app agent and MCP use `add_null` with `controls`, `element_params` to read the declaration, current source and readers,
and `link_value` with `composition`, `element`, `attr` and one of the following.

- `source: {element: "rig", attr: "turn"}` for a direct wire.
- `expression: 'prop("rig","turn") + prop("rig","bias")'` for a numeric expression in MOGA's TSX language.
- `detachAt: 0.5` for the value at that composition time in seconds.

Echo the property's `expected` when changing an existing link. Use `edit_elements` for keys on number, boolean and color controls.
The controls share composition time. Read point2 and point3 by axis, for example `prop("rig","aim.x")`.
A choice takes a list of string `options`. An element holds an id. For an earlier element's numeric property
use `prop(prop("rig","subject"),"x")`. These four kinds hold a fixed value.
