# 0010 Code layers: author-written pages, driven by seek, by their libraries, or by virtual clocks

Date: 2026-12-02 · Status: accepted

## Context

Until now every moving thing in a MOGA video was document data (keyframes, presets, springs) painted by a pure
`renderFrame(t)` (ADR 0004). That made every frame exact, lintable and editable in the Inspector, but it also meant an
agent could not use what it already knows: three.js and WebGL 3D, shaders, canvas, particles and physics, GSAP,
Lottie, CSS animations, any `requestAnimationFrame` loop. Frame accuracy does not require that limit:
HyperFrames seeks GSAP, Lottie, Web Animations and three.js through per-library adapters, and a page that only knows
its own clock can be recorded frame-exactly by making its clock virtual.

## Decision

A new layer type, `code` (`add_code`, or `type: "code"` with `props.html`). Its page runs in a sandboxed iframe
(`allow-scripts`, no same origin: it cannot call the operations or read the project) inside the layer's box, and moves
with the layer like any other (keyframes, presets, camera, transitions). Before the author's code, a shim
(`runtime/code.ts`) seeds `Math.random`, fixes `Date`, and makes `requestAnimationFrame`, timers and
`performance.now` virtual. The page is driven one of three ways, picked from what it offers (`props.drive` overrides):

| Drive     | The page                                                             | Any frame, any order          | Cost                                                              |
| --------- | -------------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------- |
| `seek`    | sets `window.seek(t)` and draws time t (three.js: pose, then render) | yes                           | one call per frame                                                |
| `adapter` | only uses GSAP, Lottie or CSS / Web Animations                       | yes: the stage seeks them     | one call per frame                                                |
| `clock`   | anything else: rAF loops, timers, stateful simulations               | yes, by stepping 1/fps from 0 | reaching t replays the page from its start; going back reloads it |

Lint adds `code/empty` (error), `code/network` (warn: a library loaded over the network makes renders depend on that
server; import it into `media/`), and `code/clock` (review: the page could set `seek` instead). A scene that holds a
code layer is hidden with `visibility: hidden`, not `display: none`, and an invisible code layer likewise: Chromium
stops drawing a frame taken out of layout and shows it blank for a while when it returns.

Project media is served with `access-control-allow-origin: *` so the sandboxed page can load module scripts from
`/media/`.

## Consequences

- Keyframe layers stay the default: only they are checked by the motion, layout and taste rules inside, and edited
  precisely in the Inspector. A code layer is checked as a box (safe area, overlap) and by its own three rules.
- Clock pages trade speed for freedom: parallel render workers each step their own copy (frames stay identical: a
  render on 1 worker and on 3 gives the same frames), and scrubbing back in the Studio replays from the layer start.
- The web version draws a code layer as the engine's `<Html>` page, in its preview, stills and export
  ([web.md](web.md) section 7a).
