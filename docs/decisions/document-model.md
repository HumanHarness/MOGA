# Document model

Decisions about what a composition document holds and how its parts are named. Terms are in [GLOSSARY.md](../../GLOSSARY.md).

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

## 3. Every tool names an element `element`

<a id="element-arguments"></a>
_Accepted with PR 3 of the scene removal._

Every operation names the thing it acts on `element`, and several `elements` (`set_props { element, props }`, `set_motion { elements: [{ element, motion }] }`, `add_note { element }`, `mark_example { scope: "element", element }`, `show_in_studio { element }`), whether it is a layer or a nested composition. A judgement of a whole nested composition is an element judgement on its id. Feedback no longer records the scene it was said in: a note on an element is placed by the element, and one on no element by the composition it was said in (`anchor.in`). The old argument names, `layer`, `layers` and `scene` (and the scopes `layer` and `scene`), are still read and mean the same, and stored records that carry a scene are read in the new form.

Answers and names follow (PR 4): `layers_at` is `elements_at` (the old name still runs, `OLD_NAMES`), and what an operation answers names an element `element` and the nested composition it is in `in` (`elements_at`, `motion`, lint issues, a code rule's findings). The prompt shows a pointed element as `<element id>` with `element=` attributes. Library records still store `layer` inside; only what leaves an operation is renamed.

Why: with scenes gone, `scene` named nothing, and `layer` beside `element` (`get_composition`, `move_element`, `render`) gave one thing two names, so a model had to learn which tool wanted which. One name, everywhere, also lets the chat show any tool call's target the same way.

Enforced by: `test/library.test.ts` (every scope, old and new names), `test/ops.test.ts` (set_props, set_motion, notes), `test/ops-motion.test.ts` (stagger), `test/render.test.ts` (`elements_at`), the lint tests (`issues[].element`), and `renamedArgs` in `ops/registry.ts`, which every call goes through.

## 4. Depth is a z per element, not a stack of layers

<a id="depth-space"></a>
_Accepted with the depth space change._

A camera may have a `lens` (px). With one, its composition is a depth space: every element stays flat and faces the camera, and is drawn at its `z` (px, 0 life size with the camera at z 0, higher nearer, as CSS and three.js count it) in perspective, scale `lens / (lens + camera.z − z)` about the camera's point, so moving the camera's `z` gives parallax. What is nearer is drawn over what is farther whatever the element order, which only breaks ties. `aperture` is the depth-of-field blur, in screen px, of something infinitely far: the blur follows a lens (`aperture · lens · |1/d − 1/d_focus|`), so a thing rushing past the camera melts into a soft shape and fades out in the last fifth of the lens. `focus` is a z, or `"@<element>"` to follow that element's z at every frame, so a keyframe from `"@title"` to `"@hero"` is a focus pull that then tracks the hero. A nested composition with `"space": "shared"` has no frame of its own: its elements go into the space of the composition it is in, seen through that camera and sorted with its elements, while keeping their own start and end. That holds for a composition element naming another composition of the project too (`core/collapse.ts`): marked shared, it collapses, as After Effects' collapsed 3D layers do, into an inline nested composition of that composition's elements (ids `<element>-<id>`) on its clock, standing where the element is placed (its `x`/`y` put the composition's centre there, its `z` sets it back; unset or at the centre, nothing moves), so a whole project can be one world of shots at their own places while each composition is still built on its own; one that plays at another rate or loops cannot, and stays a flat card. An element can be put on another of its group (`card`): it then travels, turns, scales and fades with that element as one plane and is drawn in its depth, so a card of several elements turns whole and its parts never sort behind its own background; the plane is computed at paint time (`runtime/depth.ts`), not baked into keyframes. A shape with `points` (`[x, y, z]` each, from its own `x`/`y`/`z`) is a line through the space: a Catmull-Rom curve through them, cut into pieces of about 60 px of its length, each drawn as its own frame-sized SVG at its own depth (z-index, stroke width, lens blur, near fade), with the element itself left without a transform, opacity or z-index so it forms no stacking context and its pieces sort between the other elements; `draw`/`drawStart` keep their meaning along the curve's length. A line is the one thing a flat element cannot fake by its centre's depth: a stroke that weaves behind one card and out in front of another. Without a lens nothing changes: the camera pans and zooms, `z` stacks (higher on top) and blurs by aperture px per unit, and every frame of an existing document is what it was.

Why: a move that crosses several nested compositions (an element that starts far behind the first and lands in front of the third) could not be written: each nested composition was a closed frame, and the outer composition could only draw an element over or under a whole nested one, by element order. After Effects answers that with 3D layers and a camera; here the stage is already a web page, so an element only needs a number for its depth, painted with a transform, a z-index and a blur, and the element order (the timeline's rows) goes back to being a way to group and find things. A shared nested composition draws no camera, ground or transition because it has no frame to put them on; a transition between parts of one space is a camera move or a focus pull.

Enforced by: `test/depth.test.ts` (projection, lens blur, a followed focus and its pull, shared spaces, a lens-less camera compiling as before, the `depth/*` rules, the camera edited as `@camera` with `edit_elements`), `test/depth-render.test.ts` (painted: nearer covers farther against the element order, an outer element passes between a shared composition's, inline or named, distance shrinks, a lens-less camera paints as before), and the render goldens of every example, which did not change.

## 5. A new composition has a transparent ground; an old one keeps its surface

<a id="transparent-ground"></a>
_Accepted with the transparent ground change._

`new_composition` (and so a new project's `main`) writes `meta.background: "transparent"`: nothing is painted behind its elements. A document that names no background was made before and still paints `{md.sys.color.surface}` (`DEFAULT_GROUND` in `core/ground.ts`), so every frame of an existing project is what it was. Where a composition is transparent, the Studio's preview shows its own panel through (the stage frame paints nothing); a picture that can hold alpha keeps it (a `still` PNG, a WebM in VP9, a ProRes 4444 .mov, which a transparent composition gets without `transparent: true`); one that cannot (an MP4, the JPEG frames behind it, `look`) shows black (`MATTE`), as editors and encoders fill transparency. Render lint and the design features judge contrast over a transparent ground against that black. A composition sets any ground it wants with `meta.background` (a colour token or a colour), and the Studio's format dialog shows and changes it.

Why: a composition that always painted the surface hid what was see-through, so a motion graphic meant for an editor looked the same as a finished film until it was rendered transparent. Marking the new default in the document (`"transparent"`, the value nested compositions already used) rather than in a format version keeps the rule readable in the file itself, needs no migration and leaves old documents untouched.

Enforced by: `test/ground-render.test.ts` (a new composition is transparent, an old one paints the surface, an MP4 shows black, a WebM keeps the alpha, contrast is judged against black), `test/format.test.ts`, `test/projects.test.ts`, and the render goldens of every example, which did not change.
