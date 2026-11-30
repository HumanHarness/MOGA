# 0004 Whole-frame time, ranged previews, and not adopting Effect (yet)

Status: accepted

## Whole-frame time

Before this change times were float seconds. `10.667` is 320.01 frames, and keyframes at `0.15` s fall between
frames 4 and 5 at 30 fps, so which frame a change landed on depended on rounding inside each renderer.

Now `compile()` turns every time (scene edges, keyframe `at`, transition `dur`) into a whole frame number and keeps
seconds only as `frame / fps`. A document may write seconds (`2.667`), frames (`"80f"`) or beats (`"4b"`, needs
`meta.bpm`). A time more than 1 ms from a frame is snapped and reported by `timeline/off-frame` with the exact
value to use. The stage exposes `window.FRAMES` and `window.renderFrameIndex(n)`; renderers address frames,
stills and goldens are named by frame (`f00080-light.png`), and the Studio clock shows the frame.

## Ranged previews

`preview` renders a scene or a `from`/`to` range at half size with a fast encode and returns a strip of frames
(as an image over MCP). `render` takes the same range for a full-size, frame-exact cut. On this machine a
2.7 s scene previews in about 2.5 s; the full 10.7 s teaser renders in about 10 s.

## Effect

[Effect](https://effect.website/) gives typed errors, resource scopes, structured concurrency, retries, and
Schema. We weighed it against what frame accuracy needs:

- **Frame accuracy is a data-model property, not a runtime one.** It comes from integer frame time and pure,
  closed-form evaluation (`renderFrame(t)` has no clock, no state). Effect does not change either; the kernel
  (`core/`, `runtime/`) runs as plain scripts in the stage page and must stay dependency-free.
- **Where Effect would help is the render pipeline**: Chromium pages, ffmpeg processes, temp files, parallel
  workers, cancellation. This change fixed two real leaks there (parallel workers launched extra Chromium
  processes; keep-alive sockets kept the CLI from exiting), each in a few lines with a memoised launch and
  `closeAllConnections()`.
- **Cost**: a second programming model for every contributor and agent, a large dependency, and generator-style
  code across the operations. The registry already validates every input with JSON Schema at the edge.

Decision: do not adopt Effect now. Revisit when the render pipeline grows (remote render workers, retries,
cancellation from the Studio, streaming previews). Then adopt it inside DP4 (`ops/render.mjs`) only, where
resources and concurrency live, and keep the kernel plain.
