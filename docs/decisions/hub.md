# MOGA Hub decisions

MOGA Hub (`hub/worker.ts`, DP14) lists packages and serves them by content hash. These are the decisions about what it counts and how it ranks.

<a id="popularity"></a>

## Popularity: downloads per day, rankings computed on request, favorites outlive packages

Every download of a package file (`GET /v1/blobs/<hash>`) adds one to the package's all-time `imports` and to its row for the UTC day in `downloads`. Search takes `sort`, modelled on the Tobs Marketplace's rankings (BotHarness/DeepSeekBot `docs/decisions/marketplace.md`):

- `hot`: downloads in the last 7 days; ties go to favorites, then all-time downloads, then the name.
- `rising`: downloads in the last 7 days minus the 7 days before, for packages with at least `RISING_FLOOR` (3) downloads this week and more than the week before.
- `new`: first published. `downloads` and `favorites`: all-time counts.

Unlike Tobs, which snapshots its rankings once a day from a cron job, the Hub computes them in the search query (the `downloads` table is small, and search answers are cached for 30 seconds). Like Tobs's Apply Count, a download is not deduplicated or protected against inflation: nothing depends on the number yet. Revisit both before a ranking decides anything of value.

A signed-in person keeps favorites (`favorites`, one row per person and package; `packages.favorites` counts them). Only a package on the Hub can be added. When a package is unlisted, loses its last listed version, or is deleted, its favorites stay on each person's list marked unavailable (`unlisted`, `taken-down`, `deleted`) and can still be removed; a deleted one keeps the title it had and is marked `deleted_at`, so a new package that later takes the name is not kept by them.

Why: the website and the Studio need a "what is good right now" view that is not just "newest", and people asked to keep packages they like. Counting per day is the least data that supports a week-over-week ranking. Keeping a removed favorite tells the person what happened instead of making it vanish.

Enforced by: [rankings and favorites](../../test/hub.test.ts).

<a id="live-preview"></a>

## Live preview: the Hub builds each package's components, nothing asked of the publisher

A package's cover is a still. To show what a component does, the Hub answers `GET /v1/stage/<hash>` with each of its components (a bundle's in order) set alone in a preview document (the same document `preview_component` makes: a 1280×720 frame, the component in a 480×480 box, its animatable numbers run across their range) with its built module in `doc.components`, and the tokens a stage needs. The website's market page loads it into MOGA's own stage page (the web Studio's `/stage`) in a sandboxed frame and drives it over the stage's host channel (`load`, `frame`, `play`, `pause`, `theme`), so a visitor can play, drag or swipe sideways through it.

- **Built on the Hub, not packed.** Packages hold sources (TypeScript, JSX, their own modules), which only esbuild turns into what the stage loads. Putting a build in the package was ruled out: older MOGA versions refuse a package with files outside its component or bundle, and a build would have to be trusted to match its source. Asking publishers for a demo was ruled out too: most will not make one. The Worker runs esbuild-wasm (`hub/edge.ts`, about 3.7 MB of the script) with the options MOGA itself uses (`ops/component-build.ts`), from the package's files in memory; a build takes a few milliseconds.
- **Kept by hash.** The first request builds and keeps the answer in R2 at `stage/<STAGE_FORMAT>/<hash>.json`; the same bytes always build the same way, so it is never built again until `STAGE_FORMAT` changes. Looking is not importing: it counts no download.
- **Sandboxed.** The frame has no origin of its own (`sandbox="allow-scripts"` without `allow-same-origin`), so a package's code cannot reach the web Studio's storage on app.trymoga.app.
