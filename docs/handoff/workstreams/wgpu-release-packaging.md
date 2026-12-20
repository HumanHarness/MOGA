# Handoff: wgpu engine — desktop release packaging (Linux / macOS / Windows)

Repository: HumanHarness/MOGA. All work targets the `feature/wgpu` branch. No work-in-progress branch is left open: everything finished in this thread is merged.

## Decisions already made by the user

- CEF (Chromium, for `Html` elements) ships **inside** the desktop app. It is not downloaded on first use. The app is bigger, but there is less that can go wrong, and the CEF version is fixed per app release. It updates with the app through the nsh updater.
- Windows ships **both** an installer and a portable zip.
- Releases are never uploaded or published from a test run (`studio-release.ts upload` and `publish` are not run).

## Merged in this thread (feature/wgpu)

| PR   | Issue | What                                                                                                                      |
| ---- | ----- | ------------------------------------------------------------------------------------------------------------------------- |
| 1349 |       | page server pump fix                                                                                                      |
| 1367 | #1366 | CEF page load state machine (`Load` enum in engine/src/outside/cef.rs)                                                    |
| 1370 | #1369 | ops/cef.ts as an Effect program (download/unpack states, cancel, timeouts)                                                |
| 1372 | #1338 | CEF carried in the app (scripts/engine-build.ts `carryCef`, engine split into 12 parts, MOGA_CEF_PATH)                    |
| 1385 | #1384 | packaged converter (dist/convert.js, engine/library, component packs)                                                     |
| 1392 | #1390 | engine/pkg (Wasm) in the package; Windows uses System32 tar.exe                                                           |
| 1393 | #1391 | exports and stills use the CEF build when a composition has Html                                                          |
| 1427 | #1426 | macOS: moga-gpu signed with JIT entitlements (engine/moga-gpu.entitlements); notarized CEF renderers crashed without them |
| 1435 | #1434 | macOS: Wasm build uses Homebrew LLVM (Apple `ar` can't index wasm objects)                                                |
| 1439 | #1433 | CEF: ignore the old document's picture after going back in time (the flaky "went past frame n" in the cef job)            |

## Verified results

- **Linux** (cloud container): `node scripts/studio-release.ts package` passed. tar.gz 366 MB; engine 340 MB in 6 parts; CEF 326 MB unpacked. The packaged `moga serve --desktop` draws a page with the carried CEF, with no download. It converts the sample to TSX, serves /engine/pkg, and draws Html stills.
- **macOS, ad hoc signing** (Mac mini): arm64 331 MB, x86_64 358 MB. The engine unpacks in about 3 s and the page draws.
- **macOS, signed and notarized** (MacBook Air; Developer ID "MUFENG YANG (427XPVT82U)", notarytool keychain profile `moga-notary`):
  - Both archives were Accepted by notarization. `spctl` reports "Notarized Developer ID"; `stapler validate` passes.
  - arm64 335 MB, x86_64 367 MB.
  - `moga-gpu` carries the allow-jit and allow-unsigned-executable-memory entitlements.
  - A page frame draws in 3.3 s, and a TSX still with an Html layer is correct.
  - Output is in `~/Documents/code/moga-release-0.3.0-jit-20261214/` on the Air.
  - Two unpacked engines (about 730 MB each) are still in `~/Library/Application Support/app.moga.studio/engine/`. Delete them if you want the space back.
- **Windows** (BEAR-PC, first run): the zip packaged (366.5 MB). There was no installer, because Inno Setup was not installed. The issues found there (engine/pkg 404, Git's tar) are fixed.

## Still open

1. **Windows installer + portable zip: in progress, no result yet.** The web thread's Remote Control session on BEAR-PC was running it. Remaining steps on BEAR-PC:
   - Install Inno Setup 6.
   - In a fresh worktree of the latest `origin/feature/wgpu`, run `node scripts/studio-release.ts package`. Do not upload, publish, commit or push.
   - Record the installer and zip file names and sizes.
   - Run the installer. Check: does it need admin; does it launch from the Start menu; does an Html page draw; what does uninstall leave behind?
   - Copy the zip to another folder and run it there as a portable copy.
   - Remove the worktrees, including the leftover `D:\code\moga-release-check`.
2. **Release script must publish the installer.** In scripts/studio-release.ts, `archives()` only picks up `MOGA-<ver>-<os>-<arch>.tar.gz/.zip`, which is what the updater downloads. The Windows installer also needs to be uploaded and listed in releases.json for the website. Do this once the installer's exact file name from step 1 is known. Follow the issue convention: an issue `[1.0] …` labelled `1.0` and `area:engine`, and a PR that closes it.
3. **Optional follow-ups:**
   - The packaged app ignores `MOGA_HOME`, because nsh starts it with a stripped environment.
   - Linux packaging (AppImage, bundled LGPL FFmpeg) is #1257, which another thread has claimed.

## How to package and verify

- **Any OS:** `node scripts/studio-release.ts package`. Add `--sign` on macOS with the Developer ID identity and the notary profile; see the script's header for the flags. Output goes to `out/release/`.
- **macOS needs** `brew install llvm` (the script picks it up), the rustup targets for both arches, and wasm-bindgen 0.2.130.
- **Smoke test** the unpacked app:
  - Start it. The engine unpacks into the app support folder.
  - POST `/p/<id>/api/pages` with an html page and check that frame 3 draws with errors `[]`.
  - Run `still` on a TSX composition with an `<Html>` layer (engine/fixture/outside/film.tsx) and check the page shows in the PNG.
- **CEF tests on Linux:** `export CEF_PATH=$HOME/.cache/cef/158-linux64; cd engine; cargo test --release --features cef --test outside_cef -- --ignored`. This should report 7 passed.
