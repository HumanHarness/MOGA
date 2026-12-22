# Web HTML page capture review (#2389)

## Before switching the Marketplace

The published 2.0.0 document lacks a completion declaration. Its existing reviewed adapter remains limited to the existing verified source. No new package is eligible for that adapter. A successful browser paint of an opaque iframe can omit its contents, so a generic replacement for that adapter remains blocked. The new bound-source argument is exercised only by review fixtures. An untrusted manifest cannot supply it. No application code should construct one until source authorization, integrity and migration have been reviewed.

1. Keep the current source gate and sandbox. Review the proposed device driver separately with `node engine/library/product-ui/generate/device-3d.ts --capture-fixture > /tmp/device-review.html`. This mode only emits the candidate HTML on stdout. It leaves the shipped HTML and TSX unchanged.
2. Recheck entry alpha, steady pixels, reverse seeks, marker cropping and origin isolation on all target browsers. Compare Studio, the bound-source harness, and the export host with the existing release. Exercise authorized and rejected sources separately. Repeat after reload and a theme change. Require real Marketplace integration and cache pressure tests before enabling a new source.
3. Decide how existing installations can keep playing 2.0.0. Obtain separate review and publication authorization for a new version. Only then bind approved bytes to the requested source in the Marketplace. Roll back by retaining the original authorization and adapter. Do not repack an existing version.

## Protocol for self-contained pages

Start the file with exactly `<!doctype html><meta name="moga-capture" content="canvas-v1">`. The document must consist of one full-viewport, transparent-backed 2D canvas or preserved WebGL drawing buffer. Transparent wrappers must fill the viewport. Draw the complete picture including text into that surface. During every `moga.onFrame`, call `moga.present(canvas)` and return a promise for any outstanding drawing. An empty picture is valid. The caller removes the four CSS pixels reserved for the clock. A lost context, extra surface, CSS overlay or missing presentation fails capture. Undeclared project pages need a verifiable whole-page paint. An undeclared opaque source is unsupported. A page found unsupported is not loaded again until a file in its folder changes or another document loads. The clock strip is checked in a paint of its own, so a page smaller than the strip can be drawn at any scale. This declaration gives no permission to load a page.

The host supplies the engine frame, state and dimensions over a private port. The opaque frame accepts the parent window, its serialized origin and a fresh channel token. The host checks generation, frame, dimensions and the transferred bitmap. Caller cancellation or timeout invalidates the page. Preview and export get independent drawers and frame names. A Marketplace request uses no project cache.

## Reproduction

Run `node --test --test-concurrency=1 test/{page-capture,page-edit,web-market-device,market-bitmap,page-frames,page-bake,engine-bake,engine-page-seek,web-opfs-baked}.test.ts` with the repository's headless Chromium. Set `CHROMIUM` to an installed executable to repeat with another Chromium build. The mixed-page test reports whole-page capability. Keep default and experimental runs separate. The bound-source case simulates a successful authorization, never a new public allowlist entry.

Run `node formal/market/check.mjs` and `node formal/opfs/check.mjs` for the existing state models and negative controls. The production bridge fault test in `formal/market/review.mjs` uses seed 2389. The OPFS model checks restart and durability. The bounded quota deletion policy has a separate fault-injection test.
