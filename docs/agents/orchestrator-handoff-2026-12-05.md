# Orchestrator handoff — 2026-12-05

From the cloud orchestrator session `session_015FqwrEXjLiFnTpcXt3NX39` to the next orchestrator, which runs in a Claude Project.
All child sessions were told to **pause**, commit and push their work in progress, and report. Their replies are in the "Child replies" section at the end, appended as they arrived.

## The user and how to work with them

- Report to the user in **Chinese**.
- The orchestrator delegates to child sessions, merges green PRs, deploys, and reports.

**Standing approvals**

- Merge and deploy PRs once CI is green ("合并 CI 过的都可以合并部署").
- Never merge on red CI.
- Never use `--no-verify`, and never force-push.

**PR rules**

- UI PRs carry light and dark screenshots at iPad and desktop size.
- Reuse design tokens and components.
- `scripts/check-pr-visual-evidence.ts` checks the evidence. It needs media.botharness.ai image URLs labelled Before/After and Light/Dark, plus a `Design review:` line.
- Validate a body locally before pushing it:
  ```
  node scripts/check-pr-visual-evidence.ts --title .. --author .. --labels "" --body-file F --paths-file P
  ```
- If a GitHub write escapes `<img>` tags, use plain markdown image links instead.

**Credentials and tests**

- Real-model tests use DeepSeek via `OPENCODE_GO_API_KEY`.
- Cloudflare: `MOGA_CLOUDFLARE_API_TOKEN`. Hub publishing: `MOGA_HUB_TOKEN`.

**Content and scope**

- Don't commit third-party images to the public repo.
- The M3E poster image is unlicensed. The user accepts the risk ("等被人举报再撤下来吧"), but keep it out of the repo and PR bodies.
- Release 0.2.0 (#375) is not urgent ("不急着发").
- The phone app PRs (#399, #398, #479) are handled elsewhere. Don't touch them.

**Performance principle**

- "导出可以慢，预览要准确，快速（跟手）": export may be slow, but the preview must be accurate and fast.
- Smoothness work goes through **baking**: per composition, per frame, never per element, because element-level baking loses 3D, camera and z information.
- "别走截图途径，看 weftcut 怎么绕过的，直接读 yuv": don't capture through screenshots. Study how WeftCut avoids them and read YUV directly.

## Operations cheat sheet

**Merge a PR**

1. Mark it ready:
   ```
   gh api -X POST repos/HumanHarness/MOGA/pulls/N/ccr/ready_for_review
   ```
2. Check that `mergeable_state` is `clean`.
3. Merge:
   ```
   gh api -X PUT repos/HumanHarness/MOGA/pulls/N/merge -f merge_method=squash -f sha=<head>
   ```

**Stacked PRs.** After the lower PR is squash-merged, merge main into the upper PR's branch.

**Deploy the web app** (app.trymoga.app), from a clean checkout of origin/main:

```
pnpm install --frozen-lockfile && pnpm typecheck && CLOUDFLARE_API_TOKEN=$MOGA_CLOUDFLARE_API_TOKEN pnpm web:deploy
```

- A "malformed response from the API" error succeeds on retry.
- Check which build is live:
  ```
  curl -s https://app.trymoga.app/ | grep -oE 'src="/assets/boot[^"]+"'
  ```

**Roll the web app back**

```
npx wrangler rollback <version-id> --config web/wrangler.jsonc -m "..." -y
```

List versions with:

```
GET https://api.cloudflare.com/client/v4/accounts/332e72d480d7cb3e60ee671d3ca0cad0/workers/scripts/moga-web/versions?per_page=50&page=N
```

**Deploy the Hub** (hub.trymoga.app)

```
npx wrangler d1 migrations apply moga-hub --remote --config hub/wrangler.jsonc
```

```
npx wrangler deploy --config hub/wrangler.jsonc
```

**Deploy the sites**, from the HumanHarness/moga-site repo:

- trymoga.app: `pnpm run deploy`
- motioncn.dev: `pnpm run deploy:motioncn`

**The iPad PWA** keeps running old JS until the user swipes it away and reopens it. Ask them to do that before they judge a deploy.

**Cloud sessions can't push tags.** The proxy drops tag pushes and refuses ref creation through the API. Tags must be pushed from the user's own machine.

## Live state now

- **Web app:** `boot--6huYVpU.js` = main `6f7b7d7` (#486). It has every feature from today, with the preview-perf PRs #474, #465 and #484 **reverted** (#485).
  - The user confirms it is **not laggy**.
- **Hub:** deployed with migration `0012_review`.
- **Sites:** deployed at site #65.

**Tag `web-smooth-2026-12-05`**

- Points to `f8994237`, the build from Cloudflare version `42f948c7`, `boot-CZH6lbgR.js`. This was the smooth baseline this morning.
- It is **not on GitHub**: the tag push was refused. The user was given these commands to run locally:
  ```
  git fetch origin && git tag -a web-smooth-2026-12-05 f8994237e9377219be3d43da04fb8f533aed9846 -m "iPad smooth baseline"
  ```
  ```
  git push origin web-smooth-2026-12-05
  ```

## Top open problem: the 90 s official sample crashes on iPad

- In the iPad PWA, on the current live build, opening the 90 s official sample project shows the **full-screen loading overlay** and then **the app crashes**. This is likely a WebKit memory kill.
- The user's direction: "找到闪退原因再修". Bisect from `f8994237` (good baseline) to main `6f7b7d7`.
  - **Keep every UI/UX change.**
  - Changes that can affect memory (fonts, caching, asset or media loading, preloading, decoding, workers) may be reverted if the bisect implicates them.
  - Report the culprit and memory numbers to the user **before** opening a fix PR.
- Separate, also requested: loading a big asset must never show the full-screen loading overlay. Loading belongs in the preview panel only.
- Owner: perf child `session_015FqwrEasrSURre8dCej5NH`. It is paused; see its reply below.

## Child sessions

Resume a child by sending it a message.

| Session                            | Topic                                                                                                                                                                | State                                                                                                                                                                            |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session_015FqwrEasrSURre8dCej5NH` | Preview perf, the crash bisect, the #465 re-land                                                                                                                     | Paused. #491 (reload/crash detection) is ready and clean. Merge it when green. #492 holds the findings from re-landing #465 alone, parked and dirty.                             |
| `session_015FqwrFdyunBzMF3wZkM3mJ` | **Baking**: a persistent compressed frame cache (zstd codec from WeftCut, MIT; IndexedDB on the web, disk cache on desktop)                                          | Paused. #490 is the design doc (draft). The nested-composition per-frame key fix in frame-keys (with a CACHE_VERSION bump) is approved as its own small PR and is the next step. |
| `session_015FqwrGsS4dk5EBN9DUHczz` | moga-site: the quick-view dialog plays video and SFX, reusing the HubLivePlayer scrub bar, with sticky share and "open in project" actions and a capped media height | Paused. Site PR #66 (draft). The user approved merging and deploying both sites once it is green. Open finding: glass-blobs.mp4 seeking fails in Chromium (HTTP Range support).  |
| `session_015FqwrDRrb2WknLzM6Bkk7G` | #475, the 素材预览 tab (a Marketplace item shown large before import)                                                                                                | Idle. #475 is **dirty**: it needs main merged in, then merge it when green.                                                                                                      |
| `session_015FqwrGXNp8v2ri5KcBbySm` | Tags / hot tags                                                                                                                                                      | Blocked on the user's go-ahead to republish the official packs to the live Hub. Not asked again yet.                                                                             |
| `session_015FqwrEtAQFZDAaU9qRJg88` | M3E motion poster                                                                                                                                                    | Done. #480 stays **draft** until the user has licensed images.                                                                                                                   |

Every other child session is finished: its PRs are merged and deployed.

### Baking design constraints (agreed with the user)

**Unit of baking.** Bake per composition, per frame.

**Nested children.** A nested child composition is baked separately only if it is flattenable into its parent. It is not flattenable when any of these hold:

- it shares 3D space with the parent;
- the parent's lens or aperture applies to it;
- it has tilt;
- it uses blend or backdrop reads;
- its z order interleaves with its siblings;
- the scale it is shown at differs from the bake scale.

**Memory.**

- Keep a small ring of decoded bitmaps, at most 24.
- Store compressed bytes in IndexedDB on the web and the disk cache on desktop, with LRU eviction against the quota.

**Codec.**

- Port it from WeftCut (https://github.com/WeftCut/WeftCut, MIT): zstd in 8 row bands, checksummed RGBA, run as wasm in a worker.
- Still to do: study how WeftCut reads YUV via WebCodecs and its GPU compositor without taking screenshots, and map that onto MOGA.

**Open question for the user:** the iPad bake source. They skipped it, which is not a yes.

## Not urgent

- #375, release 0.2.0.
- Dependabot PRs #195–#199.

## Merged today

#460, #469, #467, #472, #464, #470, #474, #477, #478, #476, #481, #473, #465, #484, #459, #485 (the revert of #474, #465 and #484), #468, #482, #483, #487, #486.
Also site #64 and site #65.

Packages published: @m3e/\* 0.0.1 (7 packages), @moga/sample and @moga/sample-en 1.0.1.

## Child replies (appended at pause)
