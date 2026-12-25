# Web HTML page capture review (#2389)

## Before switching the Marketplace

The published 2.0.0 document lacks a completion declaration. Its existing reviewed adapter remains limited to the existing verified source. No new package is eligible for that adapter. A successful browser paint of an opaque iframe can omit its contents, so a generic replacement for that adapter remains blocked. The new bound-source argument is exercised only by review fixtures. An untrusted manifest cannot supply it. No application code should construct one until source authorization, integrity and migration have been reviewed.

1. Keep the current source gate and sandbox. Review the proposed device driver separately with `node engine/library/product-ui/generate/device-3d.ts --capture-fixture > /tmp/device-review.html`. This mode only emits the candidate HTML on stdout. It leaves the shipped HTML and TSX unchanged.
2. Recheck entry alpha, steady pixels, reverse seeks, marker cropping and origin isolation on all target browsers. Compare Studio, the bound-source harness, and the export host with the existing release. Exercise authorized and rejected sources separately. Repeat after reload and a theme change. Require real Marketplace integration and cache pressure tests before enabling a new source.
3. Decide how existing installations can keep playing 2.0.0. Obtain separate review and publication authorization for a new version. Only then bind approved bytes to the requested source in the Marketplace. Roll back by retaining the original authorization and adapter. Do not repack an existing version.

## What a page can use

An `<Html>` page on the web draws itself in a frame of its own, with the files it names read for it beforehand. Most pages need no change. These differ from a page opened in a tab:

- **Files.** Paths written in the HTML, the CSS, `import` statements, `import()` and plain strings are read ahead. A project file asked for while the page runs (`fetch`, `img.src`, an asynchronous `XMLHttpRequest`) is read then. A module imported by a computed address must be named somewhere in the page. A synchronous `XMLHttpRequest` is an error: use `fetch`. A page cannot read the project's own settings, `out/`, `chats/` or hidden files.
- **Missing files.** A module or a script that is not in the project is an error that names it, as on the desktop. A page whose picture, style sheet, font or other file is missing is drawn without it. The preview says which files, once while the composition is open, and so does the answer of every still, look and export (`missing`); no frame of such a page is kept. The desktop's export fails for these too.
- **Web addresses.** An https file written in the page is read by MOGA first, up to 64 MB each, and its server must allow it (CORS). One that cannot be read is an error that names it. A request to the web that the page makes up while it runs is an error too. Copy what you need into the project; `html/network` still warns.
- **The local network.** In Chrome and Edge the person is asked before MOGA reads a file for a page from their own computer or local network, and nothing is sent until they allow it. If they block it, or do not answer within 20 s, the page is an error that names the file and says to copy it into the project. Measured on 2026-12-23 in Chromium 160 with a public page and the request MOGA makes: asked, no request reached the server; blocked, none did; allowed, the file was read. Firefox asks too, for people with strict tracking protection since 149 and for everyone in steps since 151 ([Mozilla](https://support.mozilla.org/en-US/kb/control-personal-device-local-network-permissions-firefox)); not measured here. We found no such prompt documented for Safari.
- **three.js.** `three` 0.187.0, by name or from jsDelivr or unpkg, is the copy MOGA ships. Any other version is read from the address written.
- **Fonts.** A face on the web, or one of MOGA's own, that says which characters it holds (`unicode-range`) is read when the page first shows one of them, and the frame waits for it. The one with the space in it is read with the page. So a sheet for Chinese, which names over a hundred files, costs the few the page shows. A converted component's page names MOGA's own sheets where MOGA was installed when it was written; the web version reads its own copy.
- **Storage.** `localStorage`, `sessionStorage`, cookies and IndexedDB throw. Pass values in as parameters.
- **Layout.** The body is laid out inside a canvas. `html > body` in a style sheet still matches; the same selector in a script (`querySelector`) does not. `position: fixed`, viewport units and the root's background behave as in a tab.
- **Nested pages.** `iframe`, `object` and `embed` are not drawn, and the page is an error.
- **Going back.** A page with `window.seek` stays open. One that only plays forward is opened again to go back.

An export shows one version of each page. The page and its files are read when the export first draws it, and used to the end, also when the page leaves the film and comes back or is shown by another layer. Files edited meanwhile are in the next export. A file the page first asks for by a computed address while it runs is read at that moment.

A page that takes long to start stays open while it starts, up to 60 s, and the preview shows it when it is ready. An export waits up to 60 s for a frame, then fails and names the page. A page that cannot be drawn fails every export; no film is written without it.

## Protocol for self-contained pages

Start the file with exactly `<!doctype html><meta name="moga-capture" content="canvas-v1">`. The document must consist of one full-viewport, transparent-backed 2D canvas or preserved WebGL drawing buffer. Transparent wrappers must fill the viewport. Draw the complete picture including text into that surface. During every `moga.onFrame`, call `moga.present(canvas)` and return a promise for any outstanding drawing. An empty picture is valid. The caller removes the four CSS pixels reserved for the clock. A page that loses its WebGL context is opened again and draws the frame anew; losing it again there, an extra surface, CSS overlay or missing presentation fails capture. Undeclared project pages need a verifiable whole-page paint. An undeclared opaque source is unsupported. A page found unsupported is not loaded again until a file in its folder changes or another document loads. The clock strip is checked in a paint of its own, so a page smaller than the strip can be drawn at any scale. This declaration gives no permission to load a page.

The host supplies the engine frame, state and dimensions over a private port. The opaque frame accepts the parent window, its serialized origin and a fresh channel token. The host checks generation, frame, dimensions and the transferred bitmap. Caller cancellation or timeout invalidates the page. Preview and export get independent drawers and frame names. A Marketplace request uses no project cache.

## Reproduction

Run `node --test --test-concurrency=1 test/{page-capture,page-edit,web-market-device,market-bitmap,page-frames,page-bake,engine-bake,engine-page-seek,web-opfs-baked}.test.ts` with the repository's headless Chromium. Set `CHROMIUM` to an installed executable to repeat with another Chromium build. The mixed-page test reports whole-page capability. Keep default and experimental runs separate. The bound-source case simulates a successful authorization, never a new public allowlist entry.

Run `node formal/market/check.mjs` and `node formal/opfs/check.mjs` for the existing state models and negative controls. The production bridge fault test in `formal/market/review.mjs` uses seed 2389. The OPFS model checks restart and durability. The bounded quota deletion policy has a separate fault-injection test.
