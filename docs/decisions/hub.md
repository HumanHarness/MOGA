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

## Whole projects: cloud saves and public projects, one upload in chunks

A whole project goes to the Hub as a snapshot: a manifest of its files (path, size, sha256) over chunks of at most 32 MB, each kept once in R2 by its hash (`hub/projects.ts`, `ops/cloud.ts`). Saving to the cloud and publishing are two acts on it. A cloud save is private to its owner and counts toward their quota (`users.quota`, else `HUB_QUOTA`, else 1 GB) over the distinct chunks of all their snapshots. Publishing makes one snapshot public under a license (`CC-BY-4.0`, `CC-BY-NC-4.0`, `CC0-1.0`, `view-only`) after the owner confirms they may share its media; that snapshot leaves out `chats/` (unless asked) and the paths of the owner's computer in `moga.json`. Opening a public project makes a copy that is the opener's own, its `moga.json` `from` naming the source and its license: a copy of a view-only project cannot be published, a copy of anyone's credits them.

Two computers saving one project are kept simple: each folder remembers the snapshot it last matched (base). A save over a newer cloud save is refused unless forced, and a forced one leaves the other in the history (the newest 10 snapshots and the published one are kept). A pull updates a folder with no changes of its own since base; otherwise it opens the cloud's newest as a project beside it. No file is merged and nothing is ever overwritten silently.

Why chunks and not the one-file `.moga` pack: a Worker request carries at most 100 MB, footage makes projects large, and a save after a small edit should send only what changed. Chunks are also exactly what `ops/download.ts` already fetches with resume and a hash check.

Enforced by: [cloud saves and public projects](../../test/cloud.test.ts).
