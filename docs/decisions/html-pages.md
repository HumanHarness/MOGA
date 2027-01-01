# Web pages as a picture source: what a page needs, and how its parameters are keyed

Date: 2026-12-13 · Status: accepted (VeReach, 2026-12-13); the clock and the viewport are built
(`engine/src/outside/`), and so are the page checks, template and skill; parameters into the page, `moga.onFrame`,
video seeking and checking `param:<name>` against the page are not

A person or an agent writes an ordinary web page (HTML, CSS, JavaScript, three.js, canvas, GSAP) and uses it as one
layer of a composition, with some of its values keyframed on the timeline like any other attribute. How the page is
drawn is [gpu-engine.md, Browser content](gpu-engine.md#browser-content): an outside renderer (Chromium first) at
time `t`, the same pixels in preview and export, never translated. Where the element sits in the format is
[tsx-format.md, web content](tsx-format.md#web-content). This document decides the contract between the two: what
the page may assume, what it may declare, and what MOGA sets in it each frame.

The rule throughout: **a page that knows nothing about MOGA works**, and everything MOGA offers is optional and
plain web (a JSON block, CSS custom properties, one global object). No library and no build step are required.

<a id="when-a-page"></a>

**When a page is used** (_added 2026-12-31_, Vain, #3221). A person moves, times and styles an element and nothing inside a page, so
agents build 2D pictures from elements, however long or continuous, and use a page only for what elements cannot make: a
3D model, a shader, a fluid or physics simulation, a library the brief names. The page draws that one object in a box its
own size; the background, the words and the rest are elements. The outside agent's guide (`mcp/server.ts`), the built-in
agent's prompt (`agent/design-system.ts`) and the elements and html-page guides say the same. Before, they offered one
page for a whole timeline as the quickest way: over 22 films on three 2D briefs, 7 came out as one full-frame page, and
none of 22 with the new wording, at a cost per film from 12% less to 54% more by model.

## 1. A plain page needs nothing

The outside renderer takes the page to frame `t` before each picture. A shim runs before the page's own scripts:

- `requestAnimationFrame`, `setTimeout`/`setInterval`, `performance.now` and `Date` follow the engine's frame;
- `Math.random`, `crypto.getRandomValues` and `crypto.randomUUID` are seeded (the same sequence every run);
- every animation in `document.getAnimations()` (CSS animations and transitions, Web Animations) is paused and set to
  `t`;
- `<video>` and `<audio>` elements seek to `t` _(not built yet)_;
- GSAP and other rAF-driven timelines follow through the virtual `requestAnimationFrame` (they step forward from 0;
  going back reloads the page and steps again).

So an agent writes the page as it would for a browser, and the frame at `t` is the same in a preview, an export, and
any order of frames. A page that also defines `window.seek(t)` (ADR 0010's `seek` drive) is called with `t` each frame
instead of being stepped (the clock shim stays, so `requestAnimationFrame` and `Date` still read `t`), which makes
jumping to any frame cheap; that is an optimisation, never required.

The viewport is the element's `w × h` in CSS px, `devicePixelRatio` is its scale, and the background is transparent
unless the page paints one. (In CEF the viewport is 4 px taller, for the frame marker: `--moga-width` and
`--moga-height` on the root hold the element's own size, for a page that must fill it exactly; see
[gpu-engine](gpu-engine.md#browser-content).) The frame is read as sRGB footage (P3 if the page draws P3) and blended in linear light
like every layer ([colour](colour.md#blending)); what the page blends inside itself keeps the browser's look.

## 2. Parameters: one declaration in the page, keys on the element

A page declares what may be keyed in one JSON block, read without running the page (by lint, the Studio's panels and
MCP):

```html
<script type="application/moga+json">
  {
    "params": {
      "color": { "type": "color", "default": "#6750a4", "group": "Look" },
      "speed": { "type": "number", "default": 1, "min": 0, "max": 4 },
      "label": { "type": "string", "default": "Hello" }
    }
  }
</script>
```

- **The shape is the TSX `params` shape** ([tsx-format.md](tsx-format.md)): `type` is `number`, `color` or
  `string`; `default` is required; `min`, `max`, `group` and a person-facing `label` are optional. One block per page;
  a second one is an error. A page with no block has no parameters, and still works (section 1).
  A `string` that says `"translate": true` reaches the page in the language drawn, as a component's does
  ([tsx-format.md](tsx-format.md)); words written in the page itself are the page's own.
- **Names** are JavaScript identifiers (`speed`, `ringCount`); they are used as written in CSS and JS.
- **On the element**, a parameter is an attribute `param:<name>`, keyed like any attribute: a literal, a token, a list
  of keyframes or an expression of `t`. The prefix keeps a page's names apart from the element's own attributes (`x`,
  `opacity`, `src`, `start` …), so a page never has to know them.
  The type the page declares decides how text arrives: a `string` as written, even when the words name a colour
  (`silver`), a `color` as a colour. Text for a parameter of a page that cannot be read is a colour when it reads as one.

  ```tsx
  <Html id="knot" src="pages/knot.html" w={800} h={800} param:color="{md.sys.color.primary}" param:speed={(t) => 1 + t * 0.5} />
  ```

- **Lint** (`html/param-unknown`: an attribute names a parameter the page does not declare, error;
  `html/param-type`: its value is not of the declared type, error). An undeclared parameter is not passed. A declared
  one the element leaves out takes its `default`.

## 3. What MOGA sets in the page each frame

Before stepping to frame `t`, the renderer sets every declared parameter to its value at `t` in two places:

- **CSS custom properties on the root**: `--color`, `--speed`, `--label` on `document.documentElement`. A number is
  written unitless (`1.5`; use `calc(var(--speed) * 1s)` or `calc(var(--size) * 1px)`), a colour as resolved sRGB
  (`rgb(103 80 164 / 1)`: tokens are resolved in the theme shown), a string as a quoted CSS string (usable in
  `content:`). So CSS alone can follow keyframes, without a line of JavaScript.
- **`window.moga`**, one object, the same every frame:
  - `moga.params`: the values (a number, a colour as a `#rrggbb` or `#rrggbbaa` string, a string);
  - `moga.t` (seconds from the element's start), `moga.frame`, `moga.fps`, `moga.duration`;
  - `moga.mode`: `"preview"` or `"export"`;
  - `moga.onFrame(callback)`: `callback(t, params)` runs after the clock and the parameters are set and before the
    picture is taken. It may return a promise. A preview whose promise has not settled within the frame's budget keeps
    the frame before on screen, marked stale. An export waits for it, up to a time limit that fails the export and
    names the page. This is how a canvas or three.js page draws exactly the
    frame asked for instead of running its own loop.

An element with `scaleZ` (its stretch in depth, [camera](camera.md#scale-z)) gives it as one more parameter, `scaleZ`
(`--scaleZ`, `moga.params.scaleZ`), unless the page declares a parameter of that name: a three.js page multiplies its
model's depth by it, since the engine stretches only the picture's x and y.

`window.moga` exists from the first line of the page's own scripts (the shim defines it), so a page can read
`moga.params` while it sets itself up.

## 4. Loading and assets

- `src` is a project path (`pages/knot.html`, or a folder with an `index.html`). The page loads files relative to it,
  inside the project. Fonts and images the page uses are loaded before its first frame is taken.
- A project's own component converted to a page draws in MOGA's faces and tokens. It links MOGA's sheets as if they
  were in the project (`node_modules/@fontsource/…`, `runtime/m3e.css`), where no such file is: whichever MOGA draws
  the page knows them by the end of the path and reads its own. So a project moved to another folder or computer draws
  the same, and so does a page written before this rule, which holds the path to the MOGA that converted it. Reading
  them does not keep a page's frames from being kept.
- `three` and `three/addons/…` are the three.js MOGA ships, by name, with no import map in the page and no network (#3029).
  A page's own import map still says what the names in it are. The desktop puts a map of the names the page's maps do not
  have before the rest of the document's head, and answers the two addresses MOGA's pages name that version by from its own
  copy (`engine/src/outside/three.rs`); the web version resolves the names as it reads the page (`runtime/page-files.ts`).
  The version is in the names of kept frames, since the page does not hold it.
- A script the browser cannot load fails the page, in the preview and in an export, with the browser's own words: a name
  with no address, a module without what is imported from it, a file that is not JavaScript, a mistake in how it is
  written. An error the page's own code meets as it runs does not: the page goes on as it would in a browser.
- A network load goes only to the domains the project names (moga.json `pageDomains`, `page_domains`; #2521): a page
  runs its author's code, and whoever opens the project sees where it reads. `core/page-domains.ts` holds the web to
  it and `engine/src/outside/domains.rs` the desktop, by the cases in `engine/fixture/outside/domains.json`. Anything
  else is not asked for, and the page fails with the domain. The list is hashed with the page's folder, so a change of
  it opens the page again and names new frames. `formal/page-domains` checks the list and what the person was shown.
  A project of format 4.0 or earlier gets the domains its pages write out as it moves to 5.0
  (`core/page-domains-named.ts`), so it draws what it drew, and the person is shown them as any others.
  A load that is allowed is still flagged (`html/network`, warning: the render depends on that server); copy the file
  into the project instead.

## 5. Being exact, said out loud

Lint reads the page's source and flags, each with how to write it exactly:

- `html/clock` (review): a real-time source drives motion (`Date.now()` read before the shim, a worker's timer, a
  WebSocket, `fetch` while playing);
- `html/network` (warning), as above;
- `html/unexact` (error, by rendering): an optional check renders the same `t` twice, in different orders, and
  compares the pictures. A page that differs is not exact; the check names the frame.

### A lost WebGL context

Date: 2026-12-24 · Status: built (#2619), in CEF and in the browser that draws pages itself

A browser can take a page's WebGL context away: the graphics driver resets, the browser's GPU process ends, or the page
opens more than it keeps (Chromium: 16). The page runs on and its clock steps, but its canvas is blank from then on. So:

- **Nothing such a page draws is its picture.** The page is loaded again, stepped to the frame asked for and drawn anew.
  When it loses a context again before it gives that frame, the page failed: an export stops and says so, a preview keeps
  the picture before. In CEF the same holds when the page's own process ends.
- **The page is asked after its picture, not before.** It is told of a loss some time after it, and a blank picture can
  come in between: with only the event listened for, the frame drawn as the context went was exported blank, three times of
  three. So the picture of a page with a WebGL context is taken once the page answers that it still has it, which it finds
  out from the GPU process (`getError`, whose errors are kept for the page). Measured on Linux with software WebGL: about
  2 ms a frame. Pages without WebGL are not asked.
- **A context the page gives up itself** (`WEBGL_lose_context`, three.js's `forceContextLoss`) is not lost.
- **Not seen:** a context in a worker or in a frame inside the page, and a WebGPU device.

Chromium stops giving WebGL after its GPU process ended a few times in a row (three on Linux). A page that had a context
and gets none when it is loaded again is then said to have lost it, rather than drawn without.

<a id="picking-what-a-page-draws"></a>

## Picking what a page draws

_Added 2027-01-01_ (Vain, #3247). A page is one element however much it draws, so a comment on it carried four numbers
and a second. A person now points inside it, and what they point at goes with the comment:

- **A page is pointed at as any other element** (Vain, #3256: a person does not know which layer is code, and is not to
  learn a gesture for it). The pointer over it outlines the part under it, with its name, and a **click** picks that
  part. Shift adds another or takes it out. On nothing but the page's background, and beside other elements, the click
  picks the page whole; 选择图层 and its row pick it whole anywhere. A double click opens its tab.
- **Circling** on a page names the parts inside the circle, the best fit for it first. A picked part is, like a circle,
  a region on the frame: nothing in the page becomes an element, has a transform box or is edited from a panel.
- **The page is asked, not parsed.** What is there depends on the second and on what the page's code did, so the page is
  loaded once more, stepped to that frame by the same clock, and answers from inside
  (`engine/src/outside/pick.js`). That copy is only for asking: the page that draws the frames runs nothing new, its
  pixels and the names of its kept frames stay as they were, and nothing is asked of what a page may contain.
- **What a part is called** is what finds it in the page's file:
  - HTML and SVG: a selector that matches it alone, with its words.
  - three.js: its path in the scene, its geometry and material, and the page's line that added it. Haze (a glow, an
    atmosphere) lets the click through; a label drawn in space is called by its words.
  - 2D canvas: the lines that drew there, the caller first, and how many of the things they draw are in the circle. One
    line can draw a hundred dots, so a canvas is never said as if each were a thing of its own.
  - anything else (a worker, a frame inside the page, WebGPU, a shader that is the whole picture): the element, the
    region and the second, as before.
- **It is a snapshot.** `inPage` on a note holds the page's file, the region in the page's own pixels and the parts as
  they were when it was written. An edit to the page does not update it, and it is never an address to follow.

- **The copy is at the frame before anyone asks.** An answer takes 5–25 ms from a copy that is there; what takes long is
  starting it and stepping it to a late frame. So once the pointer has been over the frame, the pages are sent to the
  frame each time the playhead rests (200 ms, `getReady` in `studio/features/preview-stage.ts`), and the copies stay open 5 minutes after
  the last ask (`ASKED_IDLE_MS`, server/pages.ts). That is memory given for time: a second browser beside the preview's.
  A click that has no answer in 120 ms picks the page whole, and the part takes its place once the page says.
- **The frames on the way are not looked at.** The copy runs the page's code for them and records nothing of its canvas;
  three.js does not render them, as rendering changes no object. Recording them had been most of the wait: a page with
  900 dots went from 0:10 to 1:00 in 2.4 s, and 0.35 s since (Linux).
- **Asking never holds up the preview, nor one ask another.** On the desktop the asks go to a process of their own
  (`projectPages`, server/pages.ts). Getting ready, the pointer and a click or a circle each have a lane
  (`PageLane`, core/page-parts.ts): a newer ask drops the one before it in its lane only, in the page too, so a pointer
  that moves on does not drop a circle still being read. The preview says it is reading when that takes over 300 ms.

The element stays named as it was (`codeLayers`), and a client that does not know `inPage` still reads the note.

Measured on two 30 s pages written by models (six scenes of SVG; a three.js film), 12 changes, two models twice, 48 runs
each way, with a comment that says only "this": the circle alone was done right 37 times, with the parts 45 times, on a
third of the input tokens (10.7k against 31.7k), 65% less cost and 5 s instead of 14. Saying in words what is meant did
as well (46 of 48), which is the work this saves the person. On short pages (8 s) the parts made no difference.

Enforced by: `studio/test/page-pick.test.tsx` (hover and click), `test/page-parts.test.ts` (the web's pages), `test/pages-relay.test.ts` (asks beside the preview's), `engine/tests/outside_cef.rs`
(`the_page_server_says_what_a_page_draws_in_a_place`), `test/pointing-words.test.ts` (an agent reads it).

## 6. For agents

A template page and a skill teach the contract in a few lines: write a normal page; declare what should be keyed in
the JSON block; read it from `var(--name)` in CSS or from `moga.params` in JS; for a canvas or three.js scene, draw in
`moga.onFrame` instead of a `requestAnimationFrame` loop; do not use the network. The template:

```html
<!doctype html>
<script type="application/moga+json">
  { "params": { "color": { "type": "color", "default": "#6750a4" }, "spin": { "type": "number", "default": 1 } } }
</script>
<style>
  html,
  body {
    margin: 0;
    background: transparent;
  }
  .dot {
    width: 200px;
    height: 200px;
    border-radius: 50%;
    background: var(--color);
    animation: spin calc(2s / var(--spin)) linear infinite;
  }
  @keyframes spin {
    to {
      rotate: 1turn;
    }
  }
</style>
<div class="dot"></div>
```

## 7. Old projects

A 0.x code layer (ADR 0010, `props.html`) converts to an `Html` element whose `src` is that page written into the
project. Its `drive` needs nothing: `seek` pages keep `window.seek`, `adapter` and `clock` pages are stepped. Old
code layers had no declared parameters, so none are added.

## Standalone component previews

A still, contact sheet, package cover and the preview audit all draw the same temporary TSX placement.
For an installed 0.x component the converter reads the project and writes a scratch project under `out/tmp/`.
An unchanged library component becomes a TSX import. A local edit or custom component becomes a live `Html` page.
The TSX engine evaluates its attributes and requests the page at the frame it needs. The native still session
gets those pixels from a scoped Chromium page using the engine clock. The web engine uses the owning project's
page route. The scratch project is removed on both success and failure.

Older clients still consume the Hub stage response and its bundled modules. That wire format is independent
of how the current clients draw standalone previews.

## Rejected

- **Requiring a library or our own animation API** (GSAP, a `moga.timeline`): the point is that any page works.
- **Plain attributes for parameters** (`color=…` on `Html`): a page's names would clash with the element's own
  attributes, and the page's author cannot know that list.
- **Declaring parameters in the TSX file** instead of the page: the page is the unit an agent writes, copies and
  reuses; its parameters belong with it.
- **Discovering parameters by running the page** (reading a global it sets): lint and the panels must read them
  without a browser.

## Who does what

- Engine (the wgpu thread): parameters into the page (`Request.params` widens from numbers to a value enum for colours
  and strings), `window.moga` and `moga.onFrame`, `window.seek`, video seeking, the `html/unexact` check.
- Format (the TSX format thread): `param:<name>` attributes on `Html` and their checking against the page's block in
  [tsx-format.md](tsx-format.md#web-content); the open item there on how a web-content element's parameters reach the
  panels is answered by section 2.
- Page checks, the template and the skill (built): `engine/format/src/html_page.rs` reads a page's block (`page_params`,
  `html/block`), flags `html/network` and `html/clock` (`page_issues`) and checks a literal against its parameter
  (`param_value_issue`), each issue with a byte span in the page; the format checker calls it where it reads an
  `Html` element's page. The template and the agent's skill are `skills/html-page/`.
