# Page textures

Run `node formal/page-cache/check.mjs` with Node and Java.

- `PageTextures` follows the texture keys held in `engine/src/outside/cache.rs` through one or two asks per frame. It assumes each target has one unchanged name in that frame and the writer owns its copy at frame end. `Retained` holds the keys into idle. `Early` drops them before the second ask.
- `PageTargets` follows a browser shared by a bake and two preview targets in `engine/src/outside/cef.rs`. It checks that a preview reporting a fresh frame has written that frame into its own target. `MarkerOnly` reuses another target's marker. A successful repaint is one step here. Scheduling, failed paints and actual pixels are outside this model.

The Rust cache tests exercise randomized frame batches and pixel readback.
The CEF test in `engine/tests/outside_cef.rs` asks a real browser for the
same picture after a bake and two target changes.
