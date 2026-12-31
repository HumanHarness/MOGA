---
name: html-page
kind: guide
description: How a web page (HTML, CSS, JS, canvas, three.js, GSAP) is written so an Html element draws it as one layer of a film, with values the timeline can key. A page is only for a picture elements cannot make (a 3D model, a shader, a simulation). Read it before you write one.
---

A page for an `<Html>` element is an ordinary web page. MOGA draws it in an offscreen Chromium at the frame being
drawn and puts the picture in the film as a layer, so it moves, fades and grades like a video. The contract is
[docs/decisions/html-pages.md](../../docs/decisions/html-pages.md). Start from `{skill_dir}/template.html`.

A page is one element: the person can point at it, never at what it draws. So use one only for what elements cannot
make (a 3D model, a shader, a fluid or physics simulation, a library the brief names), draw that one object in it, and
give the element the object's own size (the frame's only when a 3D set or a simulation is the whole shot). The
background, the words, charts, arrows and cards around it are elements (skill:elements).

## 1. Write a normal page

- MOGA sets the page's clock to the frame: `requestAnimationFrame`, timers, `performance.now`, `Date`, CSS animations
  and transitions, and Web Animations all land on that frame, in preview and export alike. A CSS animation or a rAF
  loop needs nothing more.
- `Math.random` is seeded: the same numbers on every render. Draw random values once, when the page starts.
- The page fills the element's box: its viewport is the element's `w × h` in CSS px. Size things in `vw`, `vh`,
  `vmin` or `%` so the page fits any box.
- Leave the background transparent (`background: transparent` on `html` and `body`) so the film shows through. Paint
  one only when the page is the whole picture.

## 2. Declare what can be keyed

Put one block in the page's `<head>`:

```html
<script type="application/moga+json">
  { "params": { "color": { "type": "color", "default": "#6750a4" }, "spin": { "type": "number", "default": 1, "min": 0, "max": 4 } } }
</script>
```

- `type` is `number`, `color` or `string`, and `default` is required. A number may have `min` and `max`. Any
  parameter may have `group` and `label` for the panels.
- Names are JavaScript names (`ringCount`, not `ring-count`).
- Each frame MOGA sets every parameter in two places:
  - in CSS as `--color` and `--spin` on the root, where a number has no unit (`calc(var(--spin) * 1s)`);
  - in JS as `moga.params.color` and `moga.params.spin`.

  Use them there. A value a page hard-codes can't be keyed.

## 3. Draw a canvas or a 3D scene from t

Draw in `moga.onFrame((t, params) => …)` instead of running your own loop. `t` is seconds since the element started.
The same `t` must always draw the same picture, in any order:

- `three` and its addons come with MOGA: `import * as THREE from 'three'`, `three/addons/…`;
- pose everything from `t`, carrying no state from the last frame;
- set a three.js `AnimationMixer` with `mixer.setTime(t)`;
- simulate physics once on load, then read the step nearest `t`.

A page may set `window.seek = (t) => …` instead. MOGA then calls it with each frame's `t`.

`onFrame` may be `async`, so load what it needs once and `await` it there, and the first frame is never drawn half
loaded. Guard it with `if (window.moga)` so the page still plays when opened in a browser.

## 4. Keep it in the project

Load files by a path relative to the page: models, textures, fonts, data. Never load from the network: a render then
depends on that server (lint: `html/network`), and a page reads only from the domains the person added to the project
(`page_domains`). Workers, WebSockets and live data run in real time, which MOGA can't
set to the frame (lint: `html/clock`). Work them out from `t` instead.

## 5. Use it in the film

```tsx
<Html id="ring" src="pages/ring.html" x={960} y={540} w={800} h={800} param:color="{md.sys.color.primary}" param:spin={(t) => 1 + t * 0.5} />
```

- `param:<name>` keys a declared parameter like any attribute: a literal, a token, keyframes, or an expression of `t`.
- A colour may be a token, which resolves in the film's theme.
- An attribute for a parameter the page does not declare is an error, and so is one with the wrong type. A parameter
  left out takes its default.

Keep words, buttons and other UI as ordinary elements above the page. Lint reads those, but it can't read the pixels
of a page.
