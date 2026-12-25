# Grading

Decisions about colour grading a composition. Terms are in [GLOSSARY.md](../../GLOSSARY.md).

## 1. An adjustment element grades what is under it, through one shader everywhere

<a id="adjustment-element"></a>
_Accepted with the first adjustment element prototype._

A grade is an element of type `adjustment`, placed in a composition's element list like any element: it grades everything drawn before it in that composition (its ground included) and nothing after it, as an After Effects or DaVinci adjustment layer does. Its props are the grade (`exposure` in stops, `contrast`, `saturation`, `temperature`, `tint`, a master `curve`, a `.cube` `lut` with `lutMix`) and its `opacity` mixes the graded picture over the ungraded one. Every number keyframes. It has no box: it covers the frame.

MOGA's engine draws the grade in the preview, a still and an export, on the desktop and on the web ([decision](gpu-engine.md)). What follows is the page an exported HTML deck still loads.

On that page, the elements under it are laid out inside a `<canvas content="drawable">` (the WICG HTML-in-Canvas API, on by default from Chromium 157). Each rendering update the canvas draws that snapshot in 2D, grades it in WebGL 2 on an `OffscreenCanvas` with `GRADE_GLSL`, and draws the result back. A second adjustment element takes the first one's canvas with it, so grades stack in order. The order of the grade, its colour maths and the LUT's trilinear sampling are written in `core/grade.ts` twice: as the shader, and as `gradePixel` in TypeScript, which the tests hold the painted frames to.

Why: the person judges a grade in the preview before export, so the preview must be the render. CSS and SVG filters cannot apply a 3D LUT and round to 8 bits between steps; grading frames after capture would leave the preview ungraded.

Costs and limits:

- **Code elements under a grade do not show.** HTML-in-Canvas never draws cross-origin content, and a code element's page is a sandboxed frame. Lint `adjustment/code-beneath` (error) says so; put the code element after the adjustment element.
- **Pictures under a grade are resampled by the snapshot.** A scaled photo drawn through the canvas differs from the same photo composited directly by a few levels at sharp edges; flat colour and text are exact.

Enforced by: `test/grade.test.ts` (the TypeScript twin, `.cube` parsing, the element's props, the Chromium check), `test/lut-fit.test.ts` (the fit WebKit draws) and `test/grade-render.test.ts` (painted frames against the twin, a keyed change on its own frame, the first render frame not blank, the code-beneath lint).

## 2. Colour looks travel as bundle items, from open-licensed sources

<a id="looks"></a>
_Accepted with the first look packs._

A look is a `.cube` 3D LUT kept at `media/luts/<name>.cube`, which an adjustment element's `lut` names. A library folder bundles its looks like its components, skills and rules (bundle item kind `lut`, `ops/package-format.ts`): the package checks each one reads as a 3D LUT, and an import puts it back at `media/luts/<name>.cube`, filed in the bundle's folder as the media file it is. `import_file` puts a `.cube` there too, and the library lists it as 素材 (LUT).

MOGA's own packs on MOGA Hub (`scripts/looks-packages.ts`) take their looks from published sources that allow redistribution, never from "free LUT" sites that do not say so, and credit them in the package description and in every file's header: the RawTherapee Film Simulation Collection (Pat David, Pavlov Dmitry, Michael Ezra; CC BY-SA 4.0), resampled from its 144³ Hald CLUTs to 33³ through the same trilinear lookup the shader uses, as `@moga/film-color`, `@moga/film-mono` and `@moga/creative-looks`; and slay's LUTs (CC BY 4.0) as they are, as `@moga/slay-looks`. One source per pack, so each package carries one licence. Film names only say which stock a look approximates.

Why: people asked for looks to start from inside MOGA. Making our own was ruled out in favour of looks colourists already use, and a look should reach a project the way a component does: from the Marketplace, as the project's own copy.

Enforced by: `test/bundles.test.ts` (a look packed, imported and filed; a file that is not a 3D LUT refused).

## 3. What HTML-in-Canvas makes possible next

<a id="html-in-canvas"></a>
_Open: notes for later decisions._

The same mechanism (DOM laid out in a drawable canvas, drawn into WebGL each frame) gives any shader over real elements with the preview equal to the render: shader transitions between nested compositions (dissolves, displacement, pixel sorting), per-element distortion (glitch, ripple, heat haze), light effects (bloom, lens flares, light wrap), real DOM on 3D surfaces in a three.js code element, and a web export that captures the stage with `drawElementImage` instead of serialising it with snapdom.
