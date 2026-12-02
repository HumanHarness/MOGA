# Document model

Decisions about what a composition document holds and how its parts are named. Terms are in [GLOSSARY.md](../../GLOSSARY.md).

## 1. A composition holds elements and compositions; there are no scenes

<a id="no-scenes"></a>
_Accepted with the version 2 document (PR 1 of the scene removal). The tools, feedback records and library templates still say `scene` in places; later changes rename them._

A composition document holds `elements`, drawn in order (the last on top). Each element has its own `start` and `end`, counted from the start of the composition that holds it, and its keyframe and motion times count from its own start. A composition placed inside another is an element of type `composition`: written inline (its own `elements`) or referenced by name. A nested composition may carry a `background`, a `camera` and the `transition` that brings it in over the nested composition before it, which plays on under it for the transition's length. The composition's length is `meta.duration`. Element ids are unique in the whole composition, so an element is named `<composition>#<element>`. A version 1 document (scenes) is read as version 2 on load: one scene becomes the composition itself, several become nested compositions, and every frame renders as before.

Why: a scene was a second kind of container with its own time window, background, camera and transition, so every tool that edits an element took a scene too, and the data had two ways to say "a stretch of the video". A nested composition already did all of that. With one container, an element can start and end anywhere, the timeline shows one row per element under the composition it is in, feedback points at element ids, and agents name an element by its id alone.

Enforced by: `test/migrate.test.ts`, the duplicate-id check every edit runs, and the render goldens, which did not change.
