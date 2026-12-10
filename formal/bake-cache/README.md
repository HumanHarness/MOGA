# Baked frame invalidation

Run `pnpm verify:bake-cache` locally with Node, Playwright Chromium and Java. The runner uses the production PNG render cache on a fresh project for each revision and invokes the repository's pinned TLC. Each named property edit must have a visible witness in the cold RGBA data.

The fixture covers 24 revisions of an eight-frame, two-second composition. Edits cover X, Y, scale, anchors, opacity, rotation, fill, simultaneous placement tracks, removing a return key, interpolation, an inherited endpoint, moving and trimming a layer, stacking order, Code HTML, nested half-speed time, and layer and camera shutters.

- `FrameCache.tla` checks that a cache hit displays the requested cold picture. Each pair of addresses within one cache backend contributes equivalence facts from its actual keys and cold picture digests. TLC explores selection, two pending requests, out-of-order completion, cancellation, eviction and returning to an earlier address. A negative control removes the shutter sample, another removes the easing distinction, and a third publishes under the current request's key.
- `Segment.tla` checks that a published second has all its inputs and that each matches the cold revision. Its observations project every pair of positions in each compared four-frame second. Inputs can be captured or obtained from a compatible revision, in either order. Negative controls capture a miss from the live edit during a pinned job, or publish an incomplete second.

The distinct TLC states count the abstract interleavings after grouping equivalent observations. The pair count measures real keys and pictures before that reduction. Both invariants are safety properties. Extra invalidations are permitted. The finite fixture covers deterministic Code and Chromium SDR pictures. Arbitrary JavaScript histories, other render backends, hash collision resistance and unrestricted compositions require additional evidence.

The normal desktop and browser bake regressions live in `test/bake-sparse.test.ts` and `test/web-stage-isolation.test.ts`. They compare encoded outputs and timestamps and exercise the production publication paths. `test/frame-key-render.test.ts` checks the dirty frames of longer animations and conservative camera-shutter invalidation.
