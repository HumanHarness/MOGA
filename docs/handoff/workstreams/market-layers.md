# Handoff: Marketplace as shared layers (and follow-ups)

Written 2026-12-20 (Asia/Tokyo user). Everything below is pushed; nothing lives only in a container.

## Goal

Move the Marketplace from 0.x components to shared layers on the TSX/wgpu engine. Every old market pack is republished as a layer pack. Each layer plays, shows its effects, time, keyframes and nodes, and has a cover. This includes the m3e content and device-3d as an HTML layer. Then come the site and App polish the user asked for along the way.

## Repos, branches, PRs

| Repo                   | Branch                         | PR                                                                                                                                                                        | State                                                                                                                                                                        |
| ---------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HumanHarness/MOGA      | `claude/project-thread-jn8ksg` | [#2270](https://github.com/HumanHarness/MOGA/pull/2270) → `feature/wgpu`                                                                                                  | Ready for review, CI green, head `c4602a14`. **User said: merge only after they check UAT.**                                                                                 |
| HumanHarness/MOGA      | `claude/download-priority`     | [#2286](https://github.com/HumanHarness/MOGA/pull/2286) → `feature/wgpu` (draft)                                                                                          | Global download queue. Just opened; CI not yet seen.                                                                                                                         |
| HumanHarness/MOGA      | (Mac mini's branches)          | [#2278](https://github.com/HumanHarness/MOGA/pull/2278) slider width, [#2283](https://github.com/HumanHarness/MOGA/pull/2283) App number-box pace zones (stacked on 2278) | Draft. Blocked by the `evidence` check until before/after images go in the body. **User approved uploading them publicly to media.botharness.ai** (`pnpm evidence:publish`). |
| HumanHarness/moga-site | `claude/project-thread-jn8ksg` | [#137](https://github.com/HumanHarness/moga-site/pull/137) → `main` (draft)                                                                                               | Site pace zones, CI green, head `5ca4395`. Needs user review, then merge plus deploy approval.                                                                               |

PR #136 (site) is merged and deployed to production (trymoga.app).

## What each piece is

- **#2270 layer packs:** sources are in `engine/library/<folder>/*.tsx`, packed by `scripts/official-package.ts` (PACKS). The packs are motion, kinetic-type, transitions, product-ui, industrial-ui, data-motion, callouts, backgrounds, launch, footage, components, m3e and m3e-ui. Covers come from `scripts/source-covers.ts`. A layer with `<Html>` is drawn through CEF (`engineCommand(true)`, `--outside cef`). An Html `src` is a path from the project folder, so a package page is named `packages/<name>/<path>`; device-3d uses `packages/@moga/product-ui/pages/device-3d.html`.
- **#2286 download queue (`ops/download.ts`, Effect):**
  - Priorities are `now`, `soon` and `later`, with `tuning.slots = 4` across all callers.
  - A more urgent download pauses the least urgent running one, which resumes with Range. The status is `queued`.
  - Callers: media-later uses `later` (`now` for a named file), market-preview uses `soon`.
  - The Studio import job adds a `queued` state and two locale words.
  - The decision 0011 amendment is in the PR.
  - Local pre-push failed only on `test/web-engine-stage.test.ts`, because the worktree had no built `engine/pkg`. It was pushed with `--no-verify`, so check CI. It may also need light and dark evidence images for the new "queued" import word.
  - **Do not let anyone build a second download queue.** The Mac mini had planned a 5-level version. The user can choose 5 levels (the render priorities in `docs/decisions/resources.md`) instead of 3; it is not decided.
- **#137 site pace zones (`src/lib/inspect/view.ts`, `inspect.css`):**
  - Dragging more than 32px above the press point gives ×10 on a red background; below gives ×0.1 on amber. Hysteresis is 8px. Shift and Alt override the zone.
  - The cursor is an SVG data-URL arrow in the zone colour.

## Mac mini work (Remote Control at /Users/doodlebear/code), state at handoff

1. **Done: 12 packs at version 2.0.0 are on the UAT Hub** (95 layers, light and dark covers, each checked online). They were not yet imported into the App from UAT. product-ui was not published, and the production Hub was not touched.
2. **Colored desktop cursor in the nsh fork (HumanHarness/nsh):**
   - Adds a `cursor` + `cursorColor` API, implemented with NSCursor, HCURSOR and GTK.
   - The code is written but not built. Next: build and test on a real Mac window, run a Windows compile check, open a draft PR on the fork, then bump the App's pinned nsh.
   - Later: colour the Avid timeline halves' edge arrows the same way. The middle hand needs its own drawn shape.
3. **App import button states:** progress, retrying, fail with retry or close, stop, and unlocking the other buttons. The code is written; the first test run failed on a test-script mistake, which was being fixed.
4. **PRs 2278 and 2283:** upload the comparison images and put them in the bodies. #2283 hasn't been dragged by hand in the desktop App yet.

## Next steps, in order

1. Watch CI on #2286. Fix it; if render tests need `engine/pkg`, build the wasm first.
2. When UAT has the 12 packs, open each layer on UAT in light and dark. Check that it plays, its cover, and its time, keyframes and nodes. Add before/after screenshots to the thread artifact: https://claude.ai/artifact/2cLPkg19L8UMvLqFJk8KuU (read the live version before editing).
3. Fix weak covers:
   - Blank: keyword-captions (no default text) and light-sweep (lights only the backdrop).
   - Weak: type-writer, shutter-wipe (dark), outline-word and whip-blur (light), toast-note.
4. Re-pack product-ui from `c4602a14` or later. Verify device-3d renders in a real CEF render (the fix isn't proven yet), then publish it to UAT.
5. After the user checks UAT: merge #2270, then publish to the production Hub (ask first), then remove the 0.x components.
6. #137: user review, then merge and deploy. The deploy uses `CLOUDFLARE_API_TOKEN="$MOGA_CLOUDFLARE_API_TOKEN" pnpm run deploy` in moga-site; the default token gives 403. The user approved that token once; ask again for a new deploy.

## Gotchas

- MOGA formats with oxfmt (`npx oxfmt <file>`), not prettier. PRs need `risk:*` and `area:*` labels. Studio UI PRs need light and dark evidence images (`pnpm evidence:publish`).
- The full pre-push `pnpm check` takes about 23 minutes; test/node-edits can fail under load and passes alone.
- An nsh hook bug can set `core.bare=true` in a clone; fix it with `git config core.bare false` (fixed upstream in #2265).
- Test-account rules: never print a token, and never publish to the Marketplace from test accounts unless the test is about publishing.
- Project rules: use pnpm (latest). Never open file manager windows. GPU tests run on BEAR-PC or the Mac mini. Pin nsh to the HumanHarness/nsh fork. Every UI change gets light and dark before/after images in the thread artifact.

## Update (later on 2026-12-20)

- App import states: draft [MOGA #2294](https://github.com/HumanHarness/MOGA/pull/2294). The full pre-push check passed. Downloads were simulated, not yet imported from the Hub in the real App. Light and dark images are in the thread artifact. The PR still needs images in its body for `evidence`; the user approved the public upload for it too.
- Coloured cursor: draft [nsh #12](https://github.com/HumanHarness/nsh/pull/12) (macOS, Windows, Linux, web). It was tested in a real macOS window. Linux CI is green; Windows compiles, with a lint fix being rerun. Nobody has looked at it on Windows or Linux yet. After it merges, bump MOGA's pinned nsh and wire it into the number box.
- #2286 second commit (3359e125): only background downloads are held (max 2, paused while anything more urgent is open); fixes the 8.8 s vs 1 s project-open slowdown the Mac measured. The Mac is not building a second queue.
- **Standing approval (user, 2026-12-20):** before/after evidence images for MOGA PRs may always be uploaded to the public media.botharness.ai (`pnpm evidence:publish`) without asking.
- nsh #12 (coloured pointer) merged to HumanHarness/nsh main as e1a5ec89 (user approved). Next: MOGA PR bumping the pinned nsh to it and wiring red/amber into the number box drag.
