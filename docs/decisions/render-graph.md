# Render graph

Date: 2026-12-11 · Status: superseded 2026-12-25

This page is about the page stage and the JSON compositions it drew, which went with #2420, and the tests it names went
with them. The engine draws every frame now ([gpu-engine.md](gpu-engine.md), [frame-supply.md](frame-supply.md)). The
random edits it plans for are held on TSX by `test/tsx-ops-monkey.test.ts` (every operation, undo and redo),
`test/tsx-tracks-monkey.test.ts` (the timeline), `test/tsx-sync-monkey.test.ts` (live sync, with dropped sockets and
unreported writes) and `test/monkey-cloud.test.ts` (cloud saves). It is kept for its findings.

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

As in After Effects (the full camera design, from one- and two-node cameras to the timeline and the camera tools,
is [camera.md](camera.md)):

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
4. **TLC explores the interleavings over those observations.** The model of the browser's bake (`formal/bake-cache`) bound TLC's
   observation classes to real keys and cold pictures for 24 hand-picked revisions; it went with that bake (#2420).
   - **What TLC interleaves:** edits and undo with bakes pinned to a revision, scrubbing, late reads, eviction and
     pruning.
   - **What it checks:** that a frame shown or published is the cold picture of the revision it claims.

The cheap half runs in every CI run: keys for a seeded sample of a few thousand operations, and the catalogue coverage
test. The expensive half runs nightly: cold renders for a few hundred revisions, then TLC.

### What the monkey covers, and what it does not yet

Audited on 2026-12-11 against main (`90704e92`): the registry holds 310 operations, 78 of them edits (`mutates`). The
monkey runs `edit_elements`, `undo` and `redo` on a shape, a text, a nested composition and a video. Which oracle fits:

- **keys + pixels:** an edit that changes what a frame shows. Warm keys equal a cold project's (fast list), and one
  key never shows two pictures (the browser's renders checked this until they were removed, #2420).
- **files:** an edit that lands in the history. The same project files give the same keys, so undo, redo, restore and
  revert return the keys of the revision they bring back. Files means every file a key reads: compositions, tokens,
  components, media.
- **silent:** an edit that must not change a frame (notes, folders, tags, chats). Its keys and composition files are
  unchanged after it.
- **other:** live sync, the bake status and the media library, checked by their own models (`formal/sync`,
  `formal/held`, `formal/media`) and the verify skills
  (`verify-live-sync`, `verify-media-quota`, `verify-opfs-mirror`).

Ordered by how likely they are to hide a stale frame or a wrong picture: what a frame shows through time mapping,
nesting, media, or the order of adjustments and the camera.

| #   | What                                                                                                                                                                                           | Operations                                                                                                                                         | Covered                                                  | Oracle                            |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------- |
| 1   | Switching which composition is nested; the nested composition's size, fps, duration and ground; renaming or deleting it                                                                        | `edit_elements` (`composition`), `set_format`, `patch_composition` on `/meta`, `rename`, `nest_composition`, `nest_elements`, `delete_composition` | yes                                                      | keys + pixels, files              |
| 2   | Media replaced in place, relinked, moved or switched (`src`); image elements                                                                                                                   | `import_file`, `relink_media`, `move_media`, `edit_elements` (`src`)                                                                               | yes                                                      | keys + pixels, files              |
| 3   | Adjustment and camera: grades, curve and LUT, the camera's props and keyframes, lens and depth, the adjustment's place among the elements                                                      | `add_adjustment`, `edit_elements` (`@camera`, adjustment props, `order`), `move_element`                                                           | yes                                                      | keys + pixels                     |
| 4   | Tokens and theme: a colour or size the elements name                                                                                                                                           | `put_token`, `delete_token`, `import_tokens`                                                                                                       | yes                                                      | keys + pixels, files              |
| 5   | The film's own meta: size, fps, duration, ground                                                                                                                                               | `set_format`, `patch_composition`                                                                                                                  | yes                                                      | keys + pixels                     |
| 6   | Inline groups, sequences (`dur`, `attach`), transitions and presentation, cards, `space: shared`                                                                                               | `edit_elements`, `patch_composition`, `stagger_layers`                                                                                             | yes, but `stagger_layers` (row 8)                        | keys + pixels                     |
| 7   | Code, HTML and component elements: params, the page, a project component's source                                                                                                              | `add_code`, `edit_elements` (`param:`), `import_package`, `hub_import`                                                                             | yes                                                      | keys + pixels                     |
| 8   | Props the catalogue lists as later: crop, clip and masks, path `d`, polygon and star kinds, split text, text hold and wrap; motion presets, path stops, motion blur, `fixed`                   | `edit_elements`, `set_motion`, `set_keyframe`, `set_param`                                                                                         | yes, but masks (none exist: `clipX`…`clipR` is the clip) | keys + pixels                     |
| 9   | Assets and templates placed in a composition                                                                                                                                                   | `put_asset`, `use_template`, `promote_example`, `import_item`, `update_original`, `pick_variant`                                                   | yes, but `pick_variant` (row 13)                         | keys + pixels, files              |
| 10  | The same change through each edit operation                                                                                                                                                    | `set_props`, `set_param`, `set_keyframe`, `move_element`, `patch_composition`, `put_composition`                                                   | yes, but `set_keyframe` (no `dur`: another motion)       | files: equal to `edit_elements`'s |
| 11  | History beyond undo and redo                                                                                                                                                                   | `restore`, `revert`, `review_change`, `edit_change`                                                                                                | yes                                                      | files                             |
| 12  | Sync: another device's edit, a cloud save brought in                                                                                                                                           | `cloud_pull`, live room                                                                                                                            | yes                                                      | other                             |
| 13  | Edits that must not change a frame: notes, feedback, examples, rules, folders, tags, chats, references, sites, documents, labels, media info, `clean`, `put_strings` without a language picked | 40 operations                                                                                                                                      | yes, but `chat_send`, `add_site`, references, lint rules | silent                            |

Covered today: shape, text, nested composition and video elements; props with a domain; keyframe tracks; move, trim
start and end; retime (`in`, `rate`, `loop`, `hold`); restack; undo and redo. Row 1: the project has two compositions
to nest (`child` and `other`, which differ in size, fps, length and ground; `test/monkey/fixture.ts`), and the monkey
switches which one an element shows, changes a nested one's format, duration and ground, renames, deletes and makes
them again under four names, and nests one more in the film. An element left naming a deleted composition draws
nothing, and is still edited. Row 2: two videos and two pictures (an image element in the film); the monkey switches
which file a video or picture shows (by path or by id, a missing one too), replaces a file in place (`import_file`
with `replace`), imports a new one, moves it (`move_media`, by path or id), moves or deletes it by hand outside MOGA,
and relinks a missing one (`relink_media`). The key monkey's cold project forgets every kept value of the process
(`clearMemos`), so a value kept past a change of its inputs shows as a key unlike a cold one. A preview key names no
file stamp by design (`core/bake-key.ts`), so the pixel oracle holds it to one picture only while the media bytes stay
the same. Row 3: adjustment elements, added among the elements (`add_adjustment` at an index) and edited like any
element (exposure, contrast, saturation, temperature, tint, curve, the colour look by path or id, its mix; restacked
by `edit_elements` and `move_element`), two colour looks under media/luts/ that the media steps replace, move and
lose; and every composition's camera (`@camera`: position, zoom, roll, z, lens, focus on a z or on an element,
aperture, shutter), set and keyframed. Row 4: colours, sizes and fonts that name tokens (kit ones, the project's own,
and ones not made yet), `put_token` (a project token, a dark value, a kit token the project's value wins over, a token
naming another) and `delete_token` (with the token put in its place when it is used), and each composition's theme,
seed and variant. The monkey picks a category first, then one of its operations, so a category with few operations
gets its share of a 150-step pixel run. Row 5: the film's own size, frame rate, duration and ground, a category of
their own (`film`), so a 150-step run changes the film a dozen times. Row 6: two inline groups, the second brought in over the
first by a transition, a sequence of three parts (one attached to another), and a second shot over the end of the
first (the transition compositor); the monkey moves elements into and out of groups and sequences, sets a group's or a
shot's transition and a group's ground, makes a group a sequence or not, changes a part's `dur`, attaches a part to
another, puts an element on a card, and lets a group or a nested composition share the outer space. `stagger_layers`
needs motion presets, so it comes with them (row 8). An operation draws only elements it can act on, so one enabled
for a few (a part of a sequence) still runs; `MONKEY_SEEDS` runs more seeds of the key monkey by hand. Row 7: a code element whose page loads a script from the project
(`media/lib/paint.js`) and reads a param, a project component (two, `mk-chip` and `mk-dot`) and a kept site's piece
showing the site's own picture; the monkey gives the page again (`add_code`), sets and keys the param, saves the
script by hand, puts the component's source and schema again on disk, switches the tag, sets and keys an
attr, points the piece at another piece (or one that is not there), and saves the piece or its picture by hand. The
key monkey's files and the cold project hold `components/` and `sites/`. Row 8: a shape's own SVG path, its kind
(ellipse, polygon, star with its sides and inner radius), a line through a depth space (`points`), a text's wrap and
split (by character or word, with a stagger, or keyed per character), a nested composition's crop, a clip box (all
five props together, about the element), motion presets (`edit_elements` and `set_motion`) and `stagger_layers` over
them, a path of stops, and an element's motion blur, `fixed`, `idle` and `typing`, one operation each; a fast puck in
the film gives motion blur something to streak. Row 9: four assets (two shapes, a text and a picture by
its path under media/), used in the film and in `child` with props of their own over the asset's; a clip template
(a second of `child`, from a good example) and two bundles (`export_item` of `other` and of an asset). The monkey
puts an asset again (`put_asset`), saves its file by hand, switches which asset an element uses, places a new one,
deletes one nothing shows, imports the composition under a free name or the asset (shared, or a copy beside it)
with `import_item`, and puts the template in (`use_template`, which inserts a group and moves what starts later).
The key monkey's files and the cold project hold `assets/`. `pick_variant` only marks examples (row 13);
`update_original` writes another project. Row 10: `test/monkey-ways.test.ts` runs the monkey and, after each step another operation
can say, undoes it and makes it that way: an element's props through `set_props`, `patch_composition` and
`set_param`; keys put on a prop that had none through `set_param` with `t`, one stop at a time; `edit_elements`'
order through `move_element` and back; any change to one composition through `put_composition` of what it left. The
compositions and the film's frame keys must be the same (about 700 such remakes over three seeds). Row 11: a category
of its own (`past`) takes the last four changes made by the monkey and restores the project to one of them, or to
before it (`restore`), restores one element of it (`restore_element`), reverts it (`revert`), accepts or takes it
back (`review_change`, with or without force), and sets a field it changed back to what it was (`edit_change`). After
a whole restore, the key monkey holds the compositions, assets, tokens and `moga.json` to those of that version. A
step that would break the project is refused, and must leave the files as they were. Row 12: `test/monkey-sync.test.ts` runs
the monkey on one copy of its project, joined to a room in memory (`test/live-room.ts`) as the app joins one (the
project's lock, its history, a watcher on its folder); a second copy, joined from an empty folder, takes each change
in and makes edits of its own before it heard the last one, and now and then goes offline for a few steps, edits,
and catches up (or takes the room's state whole). The second copy reads its film after every change it hears, as the
preview does. After each step both copies hold the same files, each copy's kept keys equal a cold project's, and
their bake keys are equal. `test/monkey-cloud.test.ts` saves the monkey's folder to the cloud (the Hub's Worker in
this process) every few steps and pulls each save into a folder opened from it, kept open the whole time: the pull
must not stop at a conflict, and the open folder's kept keys must equal a cold project's. Row 13: a category of its own
(`quiet`, `test/monkey/quiet-ops.ts`) leaves notes on compositions and assets and goes on with their threads (reply,
more text, a fix said, the person's verdict, handled or open), judges examples (no still or clip rendered) and takes
them away, picks a variant, labels a composition, says what a media file is, files the library in folders (made,
filled, renamed, removed), translates the film's texts into French, starts, renames and deletes conversations, links
and unlinks a codebase, accepts a taste rule into TASTE.md, brings a document in and lets it go, and cleans. Each is
`silent`: the film's keys after it must be the keys before. The key monkey also keys the film in French once there are
translations. Two kept sites with design values come with the fixture, and the film's colours can name one
(`{site.brand.ink}`); a site changed by hand is a token step, not a silent one, since a key
holds every token. Not in the monkey: `chat_send` (it runs an agent), `delete_reference` of a video under media/
(a media step), `guard_example` and `delete_lint_rule` (lint rules).

Also added on 2026-12-12 (`test/monkey/elsewhere-ops.ts`, category `elsewhere`; `test/monkey/outside-world.ts`): what
the project points at outside itself. A real video (made with ffmpeg; ffprobe reads it when it is linked) sits
outside the project; the monkey links it where it is (`link_reference`), has a video element show it by its absolute
path, writes it over by hand with another video or the same one, moves it by hand to a second place and back, links
it again where it went (`relink_reference`) and lets the link go (`delete_reference`). The key monkey's files hold the
linked file's stamp wherever it is. Without ffmpeg these steps never run, and the coverage test says so; the check job
installs ffmpeg.

Added on 2026-12-12 (`test/monkey/build-ops.ts`, a category of its own, `build`): what makes compositions and
components or brings them from elsewhere. The monkey moves one or two of a composition's own elements into a
composition of their own (`nest_elements`, a group among them; one pinned to another, one fixed on the frame of a
moving camera, or a part of a sequence is refused, whole), makes every inline group a file (`separate_compositions`,
late in a run so the steps on groups have their share first), makes an empty composition (`new_composition`), starts a
project component (`import_package`, which the tag step can then pick), brings the chip in from a package
(`import_package`, under another tag or over the project's own) and from MOGA Hub (`hub_import`, two versions: one
that draws otherwise, one that draws as the project's chip does; the Hub's Worker runs in the process,
`test/monkey/hub.ts`), writes a keyframe segment (`set_keyframe`), and works with a second project (the fixture's
`upstream`, with tokens and a card of its own): imports its tokens (`import_tokens`, replace or copy), copies its card in
(`import_item`), changes the card or a token there, and writes a copy back over its original (`update_original`,
silent here). Two more silent steps: a sound under a composition (`add_sound`) and the feedback clips' height
(`clip_height`).

What the first runs found:

- **No stale key yet** in 6 seeds of 150 steps (cold pictures of every frame after each step), nor after row 1 in
  seeds 1, 2, 3 and 7 of 150 steps and 3 seeds of 400 keyed steps.
- **The pixel oracle was blind to the video** until it copied the project's media table: the project names a file by
  its id (`media:clip`) as soon as it reads a document naming it by path, and a cold project without the table draws an
  empty box.
- **A read rewrites another composition's file outside its commit.** Editing `child` reads `film`, and
  `Project.get` writes `film` back with its media ids, but the commit lists `child` only, so the history's tree no longer
  matches the files on disk. The picture is the same; history and sync invariants (row 11, 12) should check it. Since
  row 6, `Project.put` writes ids too, so only a file written outside MOGA (or before ids) is rewritten by a read.
- **Edges differ with the order of an element that is not live.** Restacking a nested composition after it ends changes
  how Chromium anti-aliases the edges of the video beside it (up to 6 pixels, none beyond anti-aliasing). The oracle
  counts these and fails only on pixels that differ beyond anti-aliasing.
- **Mutants:** dropping pose keyframes from the reuse inputs is caught by both monkeys; keying a nested composition's
  frame without `in` and `rate`, and a video's source frame without `rate`, only by the pixel oracle. The last was missed
  until `retime` existed: `set` picks one prop of some thirty, so a video's `rate` came up once in a thousand steps.
  Keying a nested composition without its meta (its head) is caught by the pixel oracle once row 1 changes a nested
  composition's ground (seed 3, step 23), and missed by the catalogue before it in 150 steps.
- **A file moved by `move_media`, or by hand, drew nothing** until the next edit of a composition: `Project.compiled`
  was kept until a composition, asset, token or component file changed, and the media table was not among them, so the
  stage doc kept the file's old path. Its inputs now include the table and the file each id names (found by the key
  monkey once its cold project cleared kept values; `test/import.test.ts`).
- **Mutant:** a file's stamp left out of the render key (its path kept) is caught by the pixel oracle when a video is
  replaced in place (seed 3, step 52).
- **Mutant:** the camera left out of a group's key is caught by the pixel oracle at a camera roll (seed 7, step 9).
- **The pixel oracle keyed previews in the light theme** while its cold render drew the film's own (`meta.theme`):
  an oracle bug, found when the monkey set a film dark. Bake and render both take the composition's theme when none is
  given, and a given one wins, for keys and pixels alike (checked: nine combinations of `meta.theme` and `theme`).
- **Mutant:** the tokens left out of the render key's head are caught by the pixel oracle at a `put_token` of a colour
  the box shows (seed 3, step 22), once operations are picked by category (before, a 150-step run made no such step).
- **Mutant:** the film's size and ground left out of the render key are caught at a ground change (seed 3, step 54),
  once the film's meta is a category of its own; while it shared one with the nested compositions' meta, two seeds of
  150 steps missed it.
- **The camera's focus on an element** must name one of its own composition's elements (`@box` in `other` is refused):
  the monkey's values for it are the composition's own ids.
- **Precision:** any change to a token makes every frame of the film render again, used or not: the head holds the
  whole token tree. A token key per element that names it would keep the rest.
- **A render failed twice with "no picture for frame 0"** (`ops/frame-grab.ts`: five begin-frames without a
  screenshot), each time while two pixel oracles ran at once on 4 cores (the second after a video the film shows was
  deleted by hand, seed 3, step 86). The same seeds passed alone, and 75 renders of step 86's project from an empty
  cache, three processes at once, all passed. Not reproduced; a first frame that brings no damage after the page
  loaded would fail this way. A third time at seed 7, step 42 (a relinked video); its steps 41 and 42 rendered 30
  times one after the other, and 80 times over four processes at once, without a failure. The error now says what each
  begin-frame answered (damage, a picture) and the page's errors, so the next one tells more. It said (#1536, CI,
  seed 7, step 38): five begin-frames, none with damage. A begin-frame that asks for a screenshot brings one whenever
  the display draws, unchanged page or not (2,700 of 15 example compositions, all at the first try), so none of the
  five drew at all, and the rule it relied on ("a frame that changed nothing is the picture before it") was wrong:
  for any later frame the same stall returned the frame before it, silently. The grabber now asks for the frame until
  the display draws it, within its answer time, and never stands the previous picture in for it. Traces of the stall
  (Linux, 3 of 15 renders in one container; Windows, 6 of 15 one day and 0 of 45 the next; 0 of 30 elsewhere) show a
  page that never drew any frame from its load on: every begin-frame without damage, Chromium logging "Readback from
  surface failed", while healthy pages drew during load. Such a page fails its frame after the answer time and the
  render takes the frame on a fresh page. The
  cause (found 2026-12-23): the target starts on about:blank, and the stage page took its place before the display had
  drawn the blank page once. About one such page in a hundred never draws: 19 of 2,373 in a loop that only opens
  pages, 12 of 760 through `openGrabber`, and 1 of 385 with Chromium in several processes, as on Windows. Waiting
  150 ms before navigating, waiting after, and resizing the page change nothing. The blank page always draws at its
  first begin-frame, so the grabber gives it one and navigates once it answers with damage (`openDrawn`): 0 of 1,547 in
  the loop, 0 of 788 through `openGrabber`, 0 of 382 in several processes. Why Chromium loses the display then is not
  known; this has not been run on Windows itself.
- **Undo after an edit that names a file by its path took back nothing, forever.** `edit_elements` wrote
  `/media/clip2.mp4`, its commit recorded that, and the next read wrote `media:clip2` after the commit: undo then took
  back that rewrite (recorded as made outside MOGA), the next read made it again, and redo was lost each time
  (`undo_state` offered a redo that `redo` refused). `Project.put` now writes media ids, as a read would
  (`test/import.test.ts`; found by the key monkey, seed 2, step 399).
- **Moving an element into a sequence with its `dur` in one edit was refused** (`edit_elements` checked `dur` against
  the list the element left), and an element moved into a sequence without one is refused, as before
  (`test/sequence.test.ts`).
- **Moving an element away from its card left it on a card that was no longer beside it** (a lint error, no refusal),
  through `edit_elements` and `move_element` (`into`), while putting it on such a card is refused. Both now refuse
  it, unless the card moves too (`test/depth.test.ts`).
- **Undo could take back the fixture**, deleting the film, which no step may: the monkey's undo stops at the project
  as made.
- **Mutant:** the transition left out of a group's key (its type and progress, and the group's own `transition`) is
  caught by the pixel oracle at a transition changed on a group being brought in (seed 6, step 11; seed 11, step 34),
  and missed in 150 steps of seeds 2 and 7, where no such change landed on frames that kept their key. Leaving out
  the progress alone is an equivalent mutant: the group's key holds its transition, and the frame its local time.
- **Mutant:** keying the film's own tree instead of the transition compositor's (`presentation`), while two shots
  overlap at a cut, is caught by the pixel oracle when the first shot switches composition (seed 7, step 33) and at a
  token the second shot's composition names (seed 3, step 81).

- **A script a code element's page loads from the project, saved again, served the old frames.** The render key named
  no file inside a page (`html`), so a page with `<script src="/media/lib/paint.js">` kept its key when the script
  changed. The files a page names under `/media/` are stamped now (`test/frame-keys.test.ts`). A file one of those
  loads in turn is not.
- **A picture a kept site's piece shows, saved again, served the old frames** for the same reason: the piece's file
  was stamped, not the pictures it names under `/sites/`. They are now (`test/frame-keys.test.ts`).
- **A graded frame depended on where the render started.** An adjustment element's canvas draws the elements under
  it from the snapshot of the paint before, so the first frame a render grabbed, and one where the picture changed,
  could show the frame before it under the grade: seed 3's film at step 83 drew frame 22 three ways (from frame 0,
  from 22, alone). The canvas now draws once more after a grade is set, so it shows the frame it was asked for
  (`test/grade-start-render.test.ts`, which replays that seed). Found by the pixel oracle, at first as a key missing
  `space: shared` on an element that was not live.
- **Not stale:** a renderer kept across renders draws a page's script, a piece and its picture saved again, as a new
  one does.
- **Mutants:** a component's code version left out of the render key is caught at a component source change (seed 7, step
  139; seed 3, step 91); a page's own files left out, at the script saved again (seed 7, step 39; seed 3 missed it).
- **Clip boxes clipped everything away.** The catalogue's values for `clipX` … `clipH` were fractions (0 to 1), but
  they are world pixels, so a clip left an element a box of one pixel or none: a test of opacity, not of the clip.
  The clip is now set as a whole, about the element, and the single-prop values are pixels.
- **An element's own switches came up once in 150 steps,** mostly as a value that draws nothing (`fixed: false`, motion
  blur on a still element, typing done before the text fades in): one operation for four fields, with values the
  fixture could not show. Each is its own operation now, motion blur only on an element that moves, typing slow
  enough (3 and 6 characters a second) to be seen at the fixture's 4 frames a second.
- **Mutants:** an element's `typing` left out of its key is caught at a typing changed (seed 2, step 94); `idle`, at an
  idle bob put on a text whose motion preset already keys its clock (seed 23, step 35); the clip box, at a clip on a
  film element (seed 3, step 128). `fixed` left out of the element's key alone is equivalent in this fixture: the film
  holds groups, so the key also names each element's order and whether it is fixed. Left out of both, it is caught
  under a camera (seed 2, step 17). Motion blur left out of the element's key is equivalent too: the pose holds where
  the element was when the shutter opened, and an element that does not move draws no streak. A path of stops left
  out of `moving` (the element keyed by where it starts) goes unseen by the pixel oracle: the fixture's puck moves
  in every frame of the film, so no two frames share a key, and a stops change on a film element with the same first
  stop needs two such steps on one element. `test/frame-keys.test.ts` and `test/frame-key-reuse.test.ts` catch it.
- **The pixel oracle's preview key ignored the kept sites' bytes** (it hashed the media only), so a piece saved again
  read as a stale preview; an oracle bug. A render failed once more with "no picture for frame 0" (seed 3, step 55,
  under a mutant) and passed on the run after.
- **A shared composition whose sequence had an element attached to a part was refused once the film had a
  transition.** Sharing the outer space prefixes the composition's ids (`core/collapse.ts`), but not the part an
  element is attached to; the transition compositor reads the collapsed document again, and the sequence then had no
  such part. The attachment is renamed with the ids now (`test/depth.test.ts`; found by the key monkey, seed 2, step
  314, after a template put a sequence with an attached text in a nested composition).
- **Mutant:** the compiled composition kept while an asset file changes (`assets/` left out of `Project.inputs`) is
  caught by the key monkey at the first `put_asset` (seed 1, step 11). An asset reaches the frame keys only through
  the compiled props, keyframes and motion it gives its elements, so no key mutant is particular to it.
- **An asset saved by hand can name a file by a path where none is** (one moved since): missing media lists it by
  that path, not an id, and `relink_media` takes it so.
- **`set_props` wrote `null` into the file** for a prop given null, where `edit_elements` removes it (and so did the
  monkey's splits and shape kinds). It removes it now (`test/ops.test.ts`; found by `test/monkey-ways.test.ts`).
- **`set_param` refused a colour look by its media id**, the way a document names it once the file is in the media
  table and the way `edit_elements` takes it, and any `.cube` filed outside `media/luts`. It takes either now, by id
  or by a path to a file that is there (`test/params.test.ts`).
- **By design, not equal:** one keyframe alone through `set_param` holds its value from the start (`paramSegments`),
  while `edit_elements`' keyframes move there from where the prop rests; `element_params` reads both as the same one
  stop, so reading the stops and writing them back through the other operation changes the frames before it.
  `set_param` puts a stop on a whole frame and `edit_elements` does not. `set_keyframe` writes a segment without
  `dur`, which no stop list makes.
- **Restoring an element, or reverting a change, could write a project that does not compile**: a part of a sequence
  put back without `dur`, or an element attached to a part no longer in its sequence. `rollback` and `edit_change`
  checked, `restore_element` and `revert` did not. All four checked through `ops/history-check.ts` before writing
  anything, until the JSON format went (#2420; found by the key monkey, seed 15, step 233).
- **Taking back a change, or setting a field back, could leave two elements with one id** in a composition, when an
  element of that id stood elsewhere by then. It was refused (seed 19, step 319); in TSX a
  change is written by the element's path, which no second element takes.
- **Mutant:** a restore that leaves in place a file the version did not hold is caught by the files oracle (seed 1,
  step 398). `pick_variant` only marks examples (row 13).
- **A file the media table names where it is not was found again by the next read, but a kept composition missed
  it.** The compiled composition was kept while the media table and the files it names stayed the same, but a file
  not where the table says is looked for under media/ (`pathOf`), and a file put there, or written over one there, did
  not count. On a second copy it showed at once: another device moved a file by hand, the copy took the change before
  the file's bytes came, and its preview drew nothing until the next edit. Such an entry's inputs now hold what the
  search reads (`lookedIn` in `ops/media-ids.ts`; `test/import.test.ts`; found by the sync monkey, seed 1, step 19).
- **A cloud pull stopped at a conflict when this folder had changed a file to just what the other computer saved.**
  Reading a project writes the media table when it finds a moved file again, so each computer that opened the project
  wrote the same table, and the next pull (and auto sync) called it a conflict. A file changed here counts now only
  when it differs from the cloud's save too (`test/cloud-sync.test.ts`; found by the cloud monkey, seed 2, step 20).
- **Labelling a composition nested in the film rendered the film again where it shows.** A nested composition's key
  reads its meta, and its colour label and icon are in it; only the Studio shows them. A key reads a composition's
  meta without them now (`drawnMeta` in `core/labels.ts`), the film's own, a nested one's and an inline group's
  (`test/frame-keys.test.ts`; found by the silent oracle, seed 7, step 80).
- **After a change outside MOGA, `undo_state` still offered the last undone change to redo**, while redo first
  records the outside change and so had nothing to redo. It says what undo and redo will do now: take back the outside
  change, and nothing to redo (`test/undo.test.ts`; found by the key monkey, seed 24, step 305: an asset saved by
  hand after an undo).
- **`set_param` refused a colour look by its id once its file was gone** (deleted by hand: missing_media lists it),
  which `edit_elements` takes. It takes any colour look the media table names now (`test/params.test.ts`; found by
  `test/monkey-ways.test.ts`, seed 3, step 261).
- **By design, not silent:** a kept site let go changes every frame's key, the film's or not, since a key holds the
  whole token tree and a site's colours are tokens ({site.<name>.…}): a site nothing uses re-renders the film. A key of
  only the tokens a frame reads would keep them.
- **Mutants:** the locales left out of `Project.inputs` is caught by the key monkey at the first French string
  (seed 1, step 39); the whole of a composition's meta in the frame key (its colour label with it) by the silent
  oracle at the first label (seed 1, step 40).
- **Mutants:** dropping what the search reads from the inputs is caught by the sync monkey (seed 1, step 19; seed 2,
  step 17); a pull that counts every change here as a conflict, by the cloud monkey.
- **A video elsewhere on disk kept its frames' keys when it was linked or let go**, though the stage draws it only
  while it is linked (`/footage` refuses any other path). A stage doc names no video at a path that is not linked
  now, so its frames render again either way (`onlyLinked` in `ops/project.ts`; `test/frame-keys.test.ts`; found by
  the pixel oracle, seed 7, step 111: `delete_reference`).
- **On Linux, live sync stopped hearing a folder put in place by a rename or deleted and made again**: a package
  installed (`import_package`, `hub_import`), a component undone and started again, a site's colours written again. Node's
  recursive `fs.watch` reports nothing more from such a folder, so a later save in it (a restore, an undo, an edit by
  hand) never reached the other copies. The watch starts anew after each burst of writes, and the folders written in
  meanwhile are heard whole (`writes.watch` in `ops/live-sync.ts`; `test/live-sync-watch.test.ts`; found by the sync
  monkey, seed 2, step 76: a restore right after a `hub_import`).
- **By design:** `set_media_info` says what a file under media/ is, for the Marketplace; a linked video is none, and is
  refused.
- **The pixel oracle's cold project kept tokens the project no longer had** once a restore took its tokens file away
  (it copied the file only while moga.json named one), and its preview check did not count the linked video's bytes.
  Both were fixed in that oracle; its cold project also took the links in moga.json.
- **Mutant:** a linked video's stamp left out of the render key is caught by the pixel oracle when the file is written
  over by hand (seed 7, step 101).
- **Mutants:** a nested composition's key holding its sounds is caught by the silent oracle at a sound put under it
  (seed 3, step 62); holding where a copy came from, at an `update_original` (seed 6, step 203).
- **A sound put under a composition nested in the film, or a copy written back over its original, rendered the film
  again.** A nested composition's meta holds the sounds under it and where a copy came from (`from`, with the
  original's version, which `update_original` moves on); neither draws. `drawnMeta` leaves them out too
  (`test/frame-keys.test.ts`, `test/exchange.test.ts`; found by the silent oracle).
- **A project component started and undone could not be started again, and was listed as a broken one**: undo took
  its files away and left its folder empty. An empty folder is no component now, and `import_package` takes it
  (`test/components.test.ts`; found by the key monkey).
- **`nest_elements` threw on an inline group or a sound** ("Cannot read properties of undefined"): it read the
  elements' times as painted layers, and a group is compiled as a group, a sound as neither (`test/nest-elements.test.ts`;
  seed 1, step 277; seed 18, step 338).
- **A note on a sound, or a sound judged as an example, was refused** ("element is not in the composition"): notes
  and examples looked for painted layers and groups only. They find a sound under the composition too (`timedOf` in
  `core/compiled-layers.ts`, `elementOf` in `ops/library.ts`; `test/notes.test.ts`, `test/library.test.ts`; found by
  the quiet steps, seed 18, step 121).
- **`add_sound` at 0 s (or anywhere) in a composition whose parts play one after another was refused**, asking for the
  `dur` it had been given (it wrote `end` and no `start`); given a start, the sound would have taken a turn as a
  part and moved every later part. It sits over the part playing at that moment now (`attach`), for `dur` or to that
  part's end (`test/ops.test.ts`; seed 7, step 293).

## Steps

Each step is one PR with its own tests:

1. **Catalogue, coverage test and the monkey test** (keys, plus cold renders on a small fixture). No change in behaviour.
2. **`plan()` and the key fold.** Keys stay byte-for-byte equal to today's.
3. **The stage builds and paints from the plan** (DOM backend). Pixel equality with the current renders across the
   examples.
4. **Depth-run and adjustment rule made explicit:** lint first, then `meta.render` for the behaviour change.
5. **Camera layers** (above), with older documents read as one camera layer at the top.
6. **Composition-level caching of nested compositions**, if measurements show it pays.
