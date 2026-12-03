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
