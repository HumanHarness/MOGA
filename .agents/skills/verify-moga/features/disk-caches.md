# Disk caches seen and emptied

## Sub-features

Settings › General says how much disk MOGA's caches take on this computer, the most they may, and how many projects they are of. A person empties them all, or the open project's.

## How to get to it (user POV)

Open Settings › General › Disk caches. Press the button for this project or for all of them and confirm.

## Driving it with verify-moga

Read `settings-caches-held`, press `settings-caches-all` or `settings-caches-project`, and answer the dialog. `node cli/moga.ts caches` answers the same numbers, by project and kind. Run `node scripts/tests.ts fast test/cache-sweep.test.ts` and `node formal/frame-supply/check.mjs` for sweeps, crashes and files in use.

## Gotchas

What was used in the last five minutes stays, so the open project seldom comes down to nothing. The web version has no such row: its caches are in the browser's storage.
