# Frames in memory and on disk

## Sub-features

The timeline shows frames in memory above the range and verified frames on disk below it.

## How to get to it (user POV)

Open a composition in the native Studio, play it and pause. Scroll and zoom the timeline. Switch to another project while the disk check is running.

## Driving it with verify-moga

Inspect `timeline-cache-memory` and `timeline-cache-disk` as frames arrive. Check that both follow the ruler and that the previous project’s spans disappear. Run `node --import ./test/home.ts --test test/timeline-cache.test.ts` and `node formal/cache-strip/check.mjs` to exercise late replies and cancellation.

## Gotchas

Disk writes can finish after playback pauses. Allow another check before comparing coverage. Missing or corrupt files must leave gaps.

For native disk read-ahead, play a composition longer than the resident window and replay it after reopening.
Compare a version without Html and one with Html. Leave gaps for Html and incomplete frames. Record successful
reads, uploads and first uses separately. Count only verified files after the writer drains. Never wait for
prefetch between playback frames. An offscreen run checks pixels and cache behavior only.
