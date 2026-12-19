# Document model

Decisions about what a composition document holds and how its parts are named. Terms are in [GLOSSARY.md](../../GLOSSARY.md).

## Independent composition definitions

<a id="independent-compositions"></a>

Each composition has one definition in `compositions/<name>.json`. A parent places it with an element whose `props.composition` names the definition. The source owns its elements, camera, ground and format. Each instance owns its placement, start and end. The library lists the definition once, regardless of how many elements reference it. Opening its source shows that file.

New projects use this format. The `separate_compositions` operation upgrades an older project's embedded definitions in one history change. The description of inline composition storage below describes the older format.

## 1. A composition holds elements and compositions; there are no scenes

<a id="no-scenes"></a>
_Accepted with the version 2 document (PR 1 of the scene removal). The tools and feedback records dropped `scene` in PR 3 (section 3); the Studio's own wiring still says it in places._

A composition document holds `elements`, drawn in order (the last on top). Each element has its own `start` and `end`, counted from the start of the composition that holds it, and its keyframe and motion times count from its own start. A composition placed inside another is an element of type `composition`: written inline (its own `elements`) or referenced by name. A nested composition may carry a `background`, a `camera` and the `transition` that brings it in over the nested composition before it, which plays on under it for the transition's length. The composition's length is `meta.duration`. Element ids are unique in the whole composition, so an element is named `<composition>#<element>`. A version 1 document (scenes) is read as version 2 on load: one scene becomes the composition itself, several become nested compositions, and every frame renders as before.

Why: a scene was a second kind of container with its own time window, background, camera and transition, so every tool that edits an element took a scene too, and the data had two ways to say "a stretch of the video". A nested composition already did all of that. With one container, an element can start and end anywhere, the timeline shows one row per element under the composition it is in, feedback points at element ids, and agents name an element by its id alone.

Enforced by: `test/migrate.test.ts`, the duplicate-id check every edit runs, and the render goldens, which did not change.

## 2. Sound is an element, and a box is a shape

<a id="element-types"></a>
_Accepted with PR 2 of the scene removal._

Music, a voice-over or an effect is an element of type `audio` (props `src`, `in`, `volume`, `fadeIn`, `fadeOut`), placed by `start` and `end` like any element; one in a nested composition stops when it does. Compiling the composition collects every audio element into the sound track the render mixes and the Studio plays (`meta.sounds` on the compiled form only). A rectangle is a `shape` with no path: a shape with `d` is an SVG path, one without is a box (`fill`, `radius`, `stroke`). A document's old `meta.sounds` list is read as audio elements named after their files, and an element of type `rect` as a shape, so every frame and the mixed sound stay as they were.

Why: a sound beside the picture in `meta` was a second timeline with its own fields (`at`, `dur`) that the timeline, feedback and nesting could not reach, and `rect` and `shape` were two names for "a drawn shape". With one kind of element per kind of thing, the element types are video, audio, text, image, code (with components) and shape, plus nested compositions.

Enforced by: `test/migrate.test.ts` (the sound track and its mix, an audio element draws nothing), the `add_sound` test, and the render goldens, which did not change.

<a id="own-sound"></a>
A video element plays its own sound (its file's, 原声), as a clip does in an editor: compiling puts it on the same sound track (`meta.sounds`, marked `video`) from where its footage plays (its start plus `props.start`, `in` seconds into the file) for as long as it shows, at its `volume` (keyframed as a volume curve; `fadeIn`, `fadeOut`), and leaves it out when `muted`, at volume 0, or when the footage plays at another speed (`rate`, or a keyframed `in`), which sound at its own speed would leave behind. A file with no sound adds nothing. The timeline draws it with its video, not as a track; the params panel tunes it (volume, mute).

Why: a person expects a video they place to be heard, and a second audio element of the same file would have to be moved, trimmed and nested with the video by hand: WeftCut pairs a linked audio layer with each video it imports, which works only because its links move both together, and MOGA has no links. Carried by the element, the sound cannot fall out of step with its picture.

Enforced by: `test/video-sound.test.ts` (compiled sound, muted, rate, volume curve, timeline, params, and `sound/twice` for an audio element that repeats it) and `test/video-sound-render.test.ts` (a film of footage, music, effects, pictures and components, its render and its preview measured: every sound within a frame of where it belongs).

## 3. Every tool names an element `element`

<a id="element-arguments"></a>
_Accepted with PR 3 of the scene removal._

Every operation names the thing it acts on `element`, and several `elements` (`set_props { element, props }`, `edit_elements { elements: [{ element, motion }] }`, `add_note { element }`, `mark_example { scope: "element", element }`, `show_in_studio { element }`), whether it is a layer or a nested composition. A judgement of a whole nested composition is an element judgement on its id. Feedback no longer records the scene it was said in: a note on an element is placed by the element, and one on no element by the composition it was said in (`anchor.in`). The old argument names, `layer`, `layers` and `scene` (and the scopes `layer` and `scene`), are still read and mean the same, and stored records that carry a scene are read in the new form.

Answers and names follow (PR 4): `layers_at` is `elements_at` (the old name still runs, `OLD_NAMES`), and what an operation answers names an element `element` and the nested composition it is in `in` (`elements_at`, `motion`, lint issues, a code rule's findings). The prompt shows a pointed element as `<element id>` with `element=` attributes. Library records still store `layer` inside; only what leaves an operation is renamed.

Why: with scenes gone, `scene` named nothing, and `layer` beside `element` (`get_composition`, `move_element`, `render`) gave one thing two names, so a model had to learn which tool wanted which. One name, everywhere, also lets the chat show any tool call's target the same way.

Enforced by: `test/library.test.ts` (every scope, old and new names), `test/ops.test.ts` (set_props, notes), `test/render.test.ts` (`elements_at`), the lint tests (`issues[].element`), and `renamedArgs` in `ops/registry.ts`, which every call goes through.

## 4. Depth is a z per element, not a stack of layers

<a id="depth-space"></a>
_Accepted with the depth space change._

A camera may have a `lens` (px). With one, its composition is a depth space: every element stays flat and faces the camera, and is drawn at its `z` (px, 0 life size with the camera at z 0, higher nearer, as CSS and three.js count it) in perspective, scale `lens / (lens + camera.z − z)` about the camera's point, so moving the camera's `z` gives parallax. What is nearer is drawn over what is farther whatever the element order, which only breaks ties. `aperture` is the depth-of-field blur, in screen px, of something infinitely far: the blur follows a lens (`aperture · lens · |1/d − 1/d_focus|`), so a thing rushing past the camera melts into a soft shape and fades out in the last fifth of the lens. `focus` is a z, or `"@<element>"` to follow that element's z at every frame, so a keyframe from `"@title"` to `"@hero"` is a focus pull that then tracks the hero. A nested composition with `"space": "shared"` has no frame of its own: its elements go into the space of the composition it is in, seen through that camera and sorted with its elements, while keeping their own start and end. That holds for a composition element naming another composition of the project too (`core/collapse.ts`): marked shared, it collapses, as After Effects' collapsed 3D layers do, into an inline nested composition of that composition's elements (ids `<element>-<id>`) on its clock, standing where the element is placed (its `x`/`y` put the composition's centre there, its `z` sets it back; unset or at the centre, nothing moves), so a whole project can be one world of shots at their own places while each composition is still built on its own; one that plays at another rate or loops cannot, and stays a flat card. An element can be put on another of its group (`card`): it then travels, turns, scales and fades with that element as one plane and is drawn in its depth, so a card of several elements turns whole and its parts never sort behind its own background; the plane is computed at paint time (`runtime/depth.ts`), not baked into keyframes. A shape with `points` (`[x, y, z]` each, from its own `x`/`y`/`z`) is a line through the space: a Catmull-Rom curve through them, cut into pieces of about 60 px of its length, each drawn as its own frame-sized SVG at its own depth (z-index, stroke width, lens blur, near fade), with the element itself left without a transform, opacity or z-index so it forms no stacking context and its pieces sort between the other elements; `draw`/`drawStart` keep their meaning along the curve's length. A line is the one thing a flat element cannot fake by its centre's depth: a stroke that weaves behind one card and out in front of another. Without a lens nothing changes: the camera pans and zooms, `z` stacks (higher on top) and blurs by aperture px per unit, and every frame of an existing document is what it was.

Why: a move that crosses several nested compositions (an element that starts far behind the first and lands in front of the third) could not be written: each nested composition was a closed frame, and the outer composition could only draw an element over or under a whole nested one, by element order. After Effects answers that with 3D layers and a camera; here the stage is already a web page, so an element only needs a number for its depth, painted with a transform, a z-index and a blur, and the element order (the timeline's rows) goes back to being a way to group and find things. A shared nested composition draws no camera, ground or transition because it has no frame to put them on; a transition between parts of one space is a camera move or a focus pull.

Enforced by: `test/depth.test.ts` (projection, lens blur, a followed focus and its pull, shared spaces, a lens-less camera compiling as before, the `depth/*` rules, the camera edited as `@camera` with `edit_elements`), `test/depth-render.test.ts` (painted: nearer covers farther against the element order, an outer element passes between a shared composition's, inline or named, distance shrinks, a lens-less camera paints as before), and the render goldens of every example, which did not change.

## 5. A new composition has a transparent ground; an old one keeps its surface

<a id="transparent-ground"></a>
_Accepted with the transparent ground change._

`new_composition` (and so a new project's `main`) writes `meta.background: "transparent"`: nothing is painted behind its elements. A document that names no background was made before and still paints `{md.sys.color.surface}` (`DEFAULT_GROUND` in `core/ground.ts`), so every frame of an existing project is what it was. Where a composition is transparent, the Studio's preview shows its own panel through (the stage frame paints nothing); a picture that can hold alpha keeps it (a `still` PNG, a WebM in VP9, a ProRes 4444 .mov, which a transparent composition gets without `transparent: true`); one that cannot (an MP4, the JPEG frames behind it, `look`) shows black (`MATTE`), as editors and encoders fill transparency. Contrast (`a11y/contrast` and the design features) is judged only where the backdrop is known, by one rule (`knownGround` in `core/ground.ts`): text over something opaque in its own composition (a filled box, a picture, footage, a nested composition) or over a group's or the top-level composition's ground is judged as before; text with nothing opaque under it all the way up to a transparent top level is not judged at all, neither error nor review. A composition is often nested in another that paints the ground, so a transparent one checked on its own says nothing about how it reads there, and an export may lay it over any footage. This follows axe-core, which reports text over a backdrop it cannot determine as "incomplete" (needs review) rather than pass or fail, and caption practice (the FCC and WCAG notes on captions over unknown video), which keeps text readable with its own outline, shadow or backing box rather than by the picture under it. Lint of a parent walks into every composition it holds: an inline nested composition's text is its own, and a composition element naming another composition has its text judged level by level (`behindText` in `core/ground.ts`): the topmost box under it in its own composition, else that composition's ground, else what the composition holding it draws under that spot, up to the top level, so a transparent card reads against the parent's plate or ground it is laid on, and not at all where nothing is opaque the whole way up. A composition sets any ground it wants with `meta.background` (a colour token or a colour), and the Studio's format dialog shows and changes it.

Why: a composition that always painted the surface hid what was see-through, so a motion graphic meant for an editor looked the same as a finished film until it was rendered transparent. Marking the new default in the document (`"transparent"`, the value nested compositions already used) rather than in a format version keeps the rule readable in the file itself, needs no migration and leaves old documents untouched.

Enforced by: `test/ground-render.test.ts` (a new composition is transparent, an old one paints the surface, an MP4 shows black, a WebM keeps the alpha, contrast is not judged over nothing and is over a plate or a ground, a composition element's text against what its parent draws under it), `test/format.test.ts`, `test/projects.test.ts`, and the render goldens of every example, which did not change.

## 6. A composition element shows a crop of its composition, and small parts are compositions of their own size

<a id="crop"></a>
_Accepted with the crop change._

A composition element takes `crop: { x, y, w, h }`, a region of the nested composition in its own pixels: only that region shows, fitted into the element's box by `fit` as the whole picture was, and with no box given the box is the crop's size, so the picture keeps its scale. It is the precomp's region of interest in After Effects and the crop of a referenced clip in an editor: one composition (a 40×40 icon, a looping micro-animation, a card) is made once at its own size and shown by many elements, each from its own region and over its own stretch of time (`in`, `start`, `rate`, `loop`, `hold`, which it already had). The renderer draws it as a clip on the nested composition's root (`clip-path: inset(...)` in its own pixels, under the same transform that fits it), so it costs nothing per frame beyond the clip; the motion rules (`core/inertia.ts`) and the default box (`core/core.ts`) take the same answer from `core/fit.ts`, and the Studio's crop rectangle keeps a copy of those lines held to it by a test, since the Studio calls only operations. Lint refuses a crop outside the picture (`composition/crop`) and measures a stretched one by the crop's shape (`composition/stretched`). A crop is a rectangle, set or cleared (`null`), not keyframed: a reveal that moves is the element's `clipX/clipY/clipW/clipH`, and any other shape is a mask in the nested composition itself. A collapsed composition (`space: "shared"`) puts its elements into the outer space and so has no picture to crop: its crop is ignored.

Image and video elements do not take a crop yet: they draw through the browser's `object-fit`, whose crop (`object-view-box`) is Chromium's alone and would differ in the preview of the desktop app; a crop of footage is a composition of the footage's size, nested and cropped.

In the Studio, a picked composition element gets a crop switch on the selection toolbar: a rectangle over the part that shows, with a handle on each edge and corner, dragged in or out to the whole picture; let go, the element is cropped and its box shrinks or grows around what stays, so nothing on screen moves. Its stretch shows under the play bar with a handle at each end: dragging the start trims its head and moves `in` by as much (at its `rate`), as an editor trims footage, and the end stops where the nested composition runs out unless it loops or holds. Both are `edit_elements`, the same edit an agent makes.

Why: agents made a full-frame code element or composition for a small part (an icon, a badge's loop) because the default box is the frame, and could not reuse one composition for two different parts of it. A part made at its own size renders, exports and nests at that size (`render` of a 40×40 composition writes a 40×40 video), and a crop lets one picture serve several places instead of copies of it.

Enforced by: `test/crop-render.test.ts` (a crop shows only its region, pixel for pixel; a crop outside the picture is `composition/crop` and the default box is the crop's size; a 40×40 composition renders and stills at 40×40), `test/format.test.ts` (`fitNested`), `test/crop-fit.test.ts` (the Studio's copy gives the renderer's answer).

## 7. A board is a composition that says it is no film

<a id="boards"></a>

A storyboard, a contact sheet or a board of variants is an ordinary composition: shots nested as composition elements with `loop: true`, laid out side by side on a large frame, so they play together and a director reviews the whole look at once. We did not add a new kind of document for it. What differs is only the check: the rules that judge a film's cuts, pacing and 1080p reading report false problems on a board (a loop wrapping reads as a handoff, labels on a 4K sheet as too small). The composition opts out with `meta.allow.film`, a reason a reviewer reads, as a layer opts out of a rule with `allow`; `FILM_ONLY` in `core/lint.ts` names the rules it leaves out, and every other check (tokens, components, media, code, nested compositions) stays. An empty reason opts out of nothing.

## 8. Animation made once lives in a composition; elements are nested, components carry no timeline

<a id="nest-elements"></a>
_Accepted with nest_elements._

The model is After Effects': every element has a stretch of time in the composition that holds it (`start` / `end`, a still picture too), its keyframes count from its own start, and a composition element shows another composition through `in` (the nested composition's second at the element's start) and `rate`, so time goes down one level at a time: `t_inner = in + (t_outer − start) × rate`, the same rule at every depth (`nestedTime` in `core/core.ts`). A composition nested in several places is one document: a keyframe changed in it changes every place, and a place that wants only part of it sets `in` and `end` (seconds 4 to 6 of a 10-second B at 0 to 2 of A: `start: 0, end: 2, props: { in: 4 }`). The project is a graph of compositions, not a tree.

`nest_elements` is After Effects' Pre-compose: elements of a composition move into a new composition, of the same size, frame rate and theme with a transparent ground, lasting from the first of them to the last, their times shifted to start at 0 and their keyframes unchanged; a composition element covering the frame takes their place in the drawing order and over their stretch, so every frame draws as before. It moves only the composition's own elements, not those inside a group, and refuses a sequence (times follow from order), a depth space (each element has its own depth), an element `fixed` under a camera, and an element pinned (`on`, `card`) or focused on across the move, so nothing changes on screen without saying so. In the Studio it is 预合成 on the menu of what is picked.

In a track composition it takes clips, or whole tracks, as Premiere's Nest does: the new composition has the same tracks holding the moved clips (with each track's name, colour and mute, not its lock or solo), and one clip shows it in their place, on the lowest track they were on, or the first free one above it when what was left behind is in the way. A clip on a locked track is refused. In the Studio it is on a clip's and a track's menu.

A component gives its element a box and draws from the element's time (`ctx.duration`); it has no timeline of its own and no keyframes. An animation made once and used in many places is a composition, not a component's built-in timeline, because a composition's keyframes are edited in the Studio like any others and it nests any depth; a component's code would hide them.

We compared three ways ([prototype](https://claude.ai/artifact/D5JLEoAbaxtLayrnyxxptB)): referenced compositions (this one), inline copies (`elements` of a group, kept for a part used once: each copy is changed by itself and its keyframes are shifted by hand), and components with their own timeline (rejected: a black box in the hierarchy, edited only in code).

Enforced by: `test/nest-elements.test.ts` (the frames before and after are the same, keyframes kept, the new composition nested elsewhere is used in both, what cannot move is refused and nothing is half done), `test/format.test.ts` and `test/used-in.test.ts` (`in`, `rate`, `loop` and the time taken back).

## A project branch starts at an explicit recorded version

<a id="project-branches"></a>
_New in #1422._

`fork_branch` starts a project branch at a full project commit. Its head initially names that commit.
`set_branch_attr` changes one tracked TSX composition under the project lock, provided the expected head still matches.
Each version after the base is the hash of its predecessor, path and replacement hash.
`read_branch` resolves a composition, its relative TSX imports and its [source packages](tsx-format.md#refs)
at the requested version. Missing or corrupt objects fail the read.

### How a branch keeps its source packages

The base commit records the package hash in `moga.json`. When a composition imports a package by name,
`fork_branch` checks the whole local copy against that hash. A missing or modified package blocks the fork.
The root record keeps each imported package's file hashes and lists the TSX files the composition reaches.
Those sources share the branch object store. Relative imports inside a package stay inside it.

A reader verifies the file hashes against the base settings and loads the imported TSX from those objects.
A second device can therefore preview an old comparison after the package has been upgraded or removed.
When a standalone read needs packages to compile, it includes a minimal `moga.json` with only their names,
versions and hashes. The project's other settings and package URLs stay out of that response.
Adoption also checks that each imported TSX file in the open project still matches its reviewed bytes.

### Why branches travel separately from history

A second copy may have none of the first copy's commits. Each branch therefore carries the base settings and tracked
TSX sources it needs. A root record names the branch, original commit and source hashes. Each later record names
its parent record and one replacement. Identical sources share storage across branches. The record hash identifies
the line of work, while the version in a chat stays the same as before this change.

Two copies can extend the same head offline. Keeping both child records lets each copy discover both directions.
One keeps the original name, the other gets a suffix derived from the split. A saved name and version can still
resolve the earlier picture. Editing or adopting requires the current head of the chosen branch.
See [sync](sync.md#project-branches) for transfer, migration and privacy.

### Comparing and using project branches

A comparison references two to four sources. Each branch source names the composition, branch and exact version on that branch. Two branches can have the same version after identical edits, so a version alone cannot identify a branch. A missing version is resolved at display time. A saved reply can replay only explicitly pinned inputs because it retains the call, not its result. Loading a pinned source never falls back to working files.

`list_branches` can filter by a composition, including edits to its tracked imports. The preview shows sources in pick order. Choosing a picture asks for confirmation with the branch name. Studio sends `adopt_branch` with the reviewed head. Under the project lock it validates the sources and their base, compiles the result and replaces one changed TSX file atomically. A later edit on the branch, changes to the relevant working files or edits across multiple files stop adoption. One undo restores the prior file. Neither choice nor undo deletes alternatives, changes ratings or adds a library item.

Enforced by [the branch tests](../../test/branches.test.ts).

## Anchor point and placement

A drawn element places its local anchor point at `x`, `y` in the coordinate system of the composition holding it. `anchorX` and `anchorY` are independent pixel offsets from the top-left of its displayed box, after fitting a referenced composition or its crop into that box. Omit either axis to follow the midpoint of that dimension on every frame. Existing documents therefore keep their centered rotation and scale, including text whose size comes from its contents.

A flat nested composition draws its contents, camera and ground together. Its placement in the parent applies to that whole picture. An inline composition uses the dimensions of the enclosing frame. Each reference to another composition has its own placement. Editing a placement leaves the coordinates and keyframes of its contents in their own space. A composition with `space: "shared"` uses the shared depth space described above.

`element_params` describes the properties and their keyframes. `edit_elements` sets them together on the placement. Anchor coordinates, position, scale, rotation and opacity can each be keyframed on the element's clock. Changing the numeric anchor keeps the authored position, so the picture moves relative to that position.

## HTML presentation

An HTML deck uses the original composition timeline: each page is a half-open
range on that clock and stops on its last frame. Moving between pages plays the
new range; the person can pause or replay it. A deck is not a video element or
a new editable document type. The single file embeds the MOGA stage and the
document data for the whole composition, without review notes or unused assets.
It does not fetch the original project or run its code.

`moga export-html main` picks page boundaries from contiguous, sequential
top-level compositions. For other structures, give explicit page starts,
for example `moga export-html main --breaks '[4,8]'`. Decks support native text, shapes, nested compositions and selected project-local
audio and video containers. Source media is embedded without flattening a page into
video. The exported viewport contains only the composition, fit without cropping.
Arrow keys and single-finger swipes turn pages. Tap/click or Space plays or pauses,
and R replays the current page. The first audio playback needs a gesture, as
required by the browser. Add
audio on the main composition's clock; separately referenced nested composition
audio is not yet supported. The exporter limits embedded media to 48 MiB and
rejects remote files, missing files, and linked files. Playback depends on browser
codec support.

Built custom components run only with `--allow_components true` and only for
projects you trust. Their stage is an opaque-origin sandbox, with CSP restricting
external resource loads and no permission to navigate the parent. The raw document
does not carry unused modules. Other code elements and linked fonts are reported,
not silently flattened. System fonts can differ
across devices. The export is available in the CLI and in Web Studio.

## Tracks: absolute times on numbered rows

<a id="tracks"></a>
_Proposed 2026-12-11 with the Studio's [timeline](studio.md#timeline)._

A composition laid out in tracks says so (`timeline: "tracks"`) and keeps its tracks (`tracks: [{ id, name?, off?,
solo?, muted?, locked?, sync? }]`, bottom up; compile reads a track's switches onto what is on it, `core/tracks.ts`); each of its elements names one by id (`track`). A track has no type: any
element goes on any track ([timeline](timeline.md#any-track)). A higher track draws on top, before the element order;
numbers (track 1, 2) are worked out from the order, never stored ([timeline](timeline.md#state)). A video keeps its own
sound in its element; separating it makes an audio element of its own ([timeline](timeline.md#own-sound)). Times stay
what they are everywhere: `start` and `end` in the composition, `in` for what plays. One element at a time on a track
(lint `track/overlap`); a gap on track 1 shows the ground and is flagged (`film/gap`) unless meant. Ripple, split and
overwrite are arguments and operations that write these times ([studio](studio.md#timeline)); the document never
stores "after the one before". A composition without `timeline` draws its elements in order, as now. A composition
written with `sequence: true` and `attach` is migrated into this form (track 1 for its parts, the tracks above for what
was attached), and neither is written again ([studio](studio.md#timeline)). In TSX a track is a `<Track>` element holding its clips ([TSX format: track compositions](tsx-format.md#tracks)).
