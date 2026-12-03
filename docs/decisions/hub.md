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
