# Render graph

Date: 2026-12-11 · Status: proposed

## Context

A frame is painted today without an explicit graph: the browser's DOM is the graph and CSS stacking decides the
composite order.

- **The tree.** `compile()` (`core/core.ts:390`) turns a document into groups whose `children` are the draw order
  (`core/types.ts:579`). The stage builds one `View` per composition (`runtime/runtime.ts:59`), a nested composition
  element being a child `View` (`subs`, `runtime/runtime.ts:198`). Each view is `div.scene` › `div.world` ›
  `div.layer` (`runtime/runtime.ts:125–165`).
- **Per frame.** `paint(t)` runs `groupsAt` and paints each live group's look, camera and layers in document order
  (`runtime/runtime.ts:454–571`). A flat camera orders by `z`; a lens camera sorts every element by depth
  (`runtime/depth.ts:14–35`).
- **Adjustment layers already behave as After Effects' do.** One grades what was drawn before it in its own group (the
  ground, earlier elements, earlier child groups and nested compositions) and nothing above it: `splitWorlds` moves
  the earlier siblings into a pass that a WebGL grade (or an SVG filter) draws (`runtime/adjust.ts:56–292`).
- **The camera is a property, not a layer.** It belongs to a composition or a group (`Doc.camera`, `Layer.camera`) and
  compiles to a pseudo-layer `@camera` (`core/core.ts:405–421`).
- **Transitions** composite two groups' scenes with CSS looks (`runtime/transitions.ts:61–216`). Precomposition cuts
  are rewritten into inline groups first (`presentation`, `core/composition-transitions.ts:27–71`).
- **Exports use the same paint** (`renderFrameIndex`); only the capture differs (`ops/render.ts:263–399`).

The frame keys that decide what a cache may reuse (`core/frame-keyer.ts`) describe the same picture a second time, by
hand. The two have drifted before. Until #957 a video frame was keyed by its whole document rather than by the
source frame it shows, and nothing checks that every property the paint reads is one the key names.

Coming features need a declared order of operations rather than one implied by DOM nesting:

- a camera that is a layer with its own start and end, as in After Effects;
- effects and masks per layer;
- blend modes and track mattes;
- the rule for 2D layers and adjustment layers inside a depth space.

## Decision (proposed)

### One plan, folded two ways

`plan(compiled)` builds a **render plan** per composition: an ordered list of steps, the same at every depth. The
paint and the frame keys become two folds over it:

- **paint** executes it (the DOM and CSS backend today);
- **key** hashes it.

A property the paint reads is, by construction, an input the key names.

| Node        | What it is                                                                                        | Inputs                                                                                                                                                        | Output                              |
| ----------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Composition | a composition at one of its frames                                                                | size, fps, ground, its steps                                                                                                                                  | a picture                           |
| Layer       | one element                                                                                       | source, time map, mask and clip, effects, transform, depth flag, blend, visibility                                                                            | a picture placed in its composition |
| Source      | what the layer shows                                                                              | shape or text document, picture or clip file stamp and source frame, code page and seek time, component and props, a **composition node at the mapped frame** | pixels before transform             |
| Time map    | `start`, `end`, `in`, `rate`, `loop`, `hold` and their keys (`nestedTime`, `core/core.ts:677`)    | the layer's time                                                                                                                                              | the source's frame, or none         |
| Adjustment  | a grade over everything below it in its composition                                               | grade, LUT stamp, opacity                                                                                                                                     | the composite so far, graded        |
| Camera      | a layer that views the depth layers of its composition while it is live and no camera above it is | lens, focus, aperture, shutter, path, start and end                                                                                                           | a projection                        |
| Transition  | two group pictures and a look                                                                     | type, progress                                                                                                                                                | one picture                         |

A nested composition is a layer whose source is a composition node evaluated at the time map's frame. This is the
edge that makes the project a graph of compositions rather than a tree (`docs/decisions/document-model.md`).

### Order of operations in a composition

The composition's steps run bottom to top:

1. **Ground:** the composition's background.
2. **Each step in document order:**
   - **A layer:** its source at the mapped frame, then mask and clip, then effects (blur, motion blur), then the
     transform. A depth layer is projected through the active camera. The result is composited over the steps below it
     (blend: normal for now).
   - **An adjustment layer:** grades the composite so far.
3. **Depth runs:** in a composition with a lens camera, consecutive depth layers form a run that is sorted by depth
   before it is composited, as After Effects sorts consecutive 3D layers. An adjustment layer or a `fixed` layer ends
   the run.

   Today every element of a depth space is sorted together, so adjustments across depth are ill-defined. Making the run
   rule explicit changes pixels only where an adjustment sits inside a depth space. That case gets a lint first and a
   render version (`meta.render`) before its behaviour changes.

### Cameras are layers

As in After Effects:

- **Several cameras.** A composition may hold several camera layers, each with its own start and end.
- **Topmost live camera wins.** At any frame the active camera is the topmost one live then. For example, with one
  camera at 0–10 s below another at 0–5 s, the upper one views 0–5 s and the lower one views 5–10 s.
- **Not drawn.** A camera layer is not drawn. Its place in the order decides only which camera wins, and the person
  can move it like any layer.
- **Older documents.** A document's `camera` field (or a group's) is read as one camera layer at the top of its
  composition, spanning it. Nothing changes on screen. The Studio writes camera layers from then on.

### Keys come from the plan

- **Node keys:** each node's key is its static inputs plus its children's keys plus what it samples at the frame
  (pose, source frame, seek time).
- **Frame key:** the key of the composition node.

`core/frame-keyer.ts` keeps its window and cross-snapshot reuse, but over plan nodes instead of documents. The first
step reproduces today's keys exactly (golden test over the examples and the randomized edit runs), so no cache is lost
when the plan arrives.

### Cache at the composition level only

As in After Effects, pictures are cached per composition frame, keyed by the composition node's key. Today's caches are
the film's frames (render cache, baked preview frames and seconds). A nested composition's frames could be cached the
same way, by its own node key, when a backend can draw a composition alone. There are no per-layer or per-effect
caches.

### Blend modes and track mattes

Later: they need offscreen pictures in the DOM backend and are not part of this plan's first steps.

### The catalogue of what can be edited

Every editable thing is an input of some node, or is declared not to affect pixels (sound volume, labels, notes).
`catalogue(compiled)` lists them from `core/props.ts`, `core/params.ts`, the `Layer`, `Camera` and `Meta` fields, and
the plan's inputs. A test fails when:

- **Undeclared property:** a property exists that the catalogue neither maps to a node input nor declares silent.
- **Wrong key (correctness):** a generated edit of a catalogue entry leaves a frame's key unchanged while a cold render
  of that frame changes.
- **Over-invalidation (precision):** it reports frames whose key changed while their pixels did not, as the
  left-edge trim of a nested composition did before #957.

### Operations as states and actions: the monkey test feeds the model

What can be done to a project is a finite set: for each kind of element and composition, the operations the Studio
and the agents offer (set a property, add, move or delete a keyframe and change its ease, trim either edge, move,
retime with `in` and `rate`, reorder, nest and un-nest, link a card, add, move or delete a camera layer, replace a
media file, edit a code page), each over a small domain of values. Each operation has a precondition on the state of
the project (a keyframe to move must exist; un-nesting needs a nested composition), exactly as an action in a TLA+
model has an enabling condition.

1. **The catalogue declares the operations.** Each has its precondition and its value domain. It is generated from
   the property tables, plus a hand-kept list of structural operations whose coverage the catalogue test enforces.
2. **The monkey test drives the real operations.** It walks random sequences of enabled operations through the
   registry (`edit_elements`, `set_props`, `set_param`, undo and redo), as the Studio and the agents do, so a bug in
   an operation is found as well as one in the keys.
3. **The oracle is a cold render, not an expectation written by hand.**
   - For every revision, each frame's key and its pixels from a project with an empty cache are recorded.
   - **Must hold:** a key that is unchanged between two revisions has unchanged pixels.
   - **Reported:** frames whose pixels are unchanged but whose key changed (over-invalidation).
   - **Written expectations where an operation's effect is known exactly:** for example, a left-edge trim changes
     only the frames it uncovers.
4. **TLC explores the interleavings over those observations.** `formal/bake-cache/check.mjs` already binds TLC's
   observation classes to real keys and cold pictures, but for 24 hand-picked revisions. The monkey's revisions
   replace that list.
   - **What TLC interleaves:** edits and undo with bakes pinned to a revision, scrubbing, late reads, eviction and
     pruning.
   - **What it checks:** that a frame shown or published is the cold picture of the revision it claims.

The cheap half runs in every CI run: keys for a seeded sample of a few thousand operations, and the catalogue coverage
test. The expensive half runs nightly: cold renders for a few hundred revisions, then TLC.

## Steps

Each step is one PR with its own tests:

1. **Catalogue, coverage test and the monkey test** (keys, plus cold renders on a small fixture). The monkey's
   revisions feed `formal/bake-cache`. No change in behaviour.
2. **`plan()` and the key fold.** Keys stay byte-for-byte equal to today's.
3. **The stage builds and paints from the plan** (DOM backend). Pixel equality with the current renders across the
   examples.
4. **Depth-run and adjustment rule made explicit:** lint first, then `meta.render` for the behaviour change.
5. **Camera layers** (above), with older documents read as one camera layer at the top.
6. **Composition-level caching of nested compositions**, if measurements show it pays.
