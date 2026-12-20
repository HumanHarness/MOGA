# Handoff: playback buffering, frame cache disk tier (thread "重构播放引擎的缓冲与丢帧")

## Where things stand

- Repository: `humanharness/moga`. Base branch: `feature/wgpu`.
- Branch: `claude/read-ahead-disk-179774310823730`. Head: `25a814cff`, pushed. CI on 25a814cff: all green (26 passed, 2 skipped).
- PR: https://github.com/HumanHarness/MOGA/pull/2284 (draft; labels `risk:low` and `area:media`; assignee DoodleBears).
- Merge rule from the person: merge only when all of these hold:
  - CI is green;
  - a real-machine retest on BEAR-PC passes;
  - the TLA model, tests and monkey tests leave no gaps or unhandled edge cases.
- How to merge: `gh api -X POST repos/humanharness/moga/pulls/2284/ccr/ready_for_review`, then `gh api -X PUT repos/humanharness/moga/pulls/2284/merge -f merge_method=squash`.

Already merged into feature/wgpu from this thread:

- #2161, #2162 (exact-mode pacing, #2093), #2170 (disk tier, #2095), #2174.
- Follow-ups from the engineer's review: #2228 merged as PR 2235. PR 2232 (#2226 and #2227, display clock and audio clock) is in another thread. #2225 needs NSH.

## What PR 2284 contains

1. **`engine/src/playback.rs` `read_ahead`.**
   - Problem: with every frame a cache hit, playback still ran at about 10 fps on BEAR-PC. Each draw sampled the whole film at 3 times ahead, about 95 ms of a 96 ms frame.
   - Now a film with no clips samples nothing. Otherwise a draw samples at most one time ahead, and each time ahead is sampled again only once the film has moved `READ_EVERY = 0.125 s`.
   - The state behind this is `read` and `turn`, reset on seek, restart and play.
   - Test: `reading_ahead_samples_one_time_ahead_a_draw_at_most`.
2. **`engine/src/frame_cache/disk.rs`.**
   - A frame read back counts as written, so it is not written again.
   - `written` is now a `HashSet` of file names (each name includes the stamp). It is no longer cleared on `set_stamp`, and is capped at `WRITTEN_MOST = 65536`.
   - `take_loaded` drops reads whose name is not the current stamp's (stale reads after a media change).
   - `keep` removes the name from `asked` and adds it to `writing`. The writer thread sends each name back on the `put` channel once it is written.
   - A missed read whose name is in `written` is asked for again. If it was `kept` (written whole and not in flight when asked), it is also removed from `written`, so the next show writes it again (the file was pruned).
   - The `pending` count backs `FrameCache::reading_back()`.
3. **`ops/engine-baked.ts`.**
   - When a rename fails and the target already exists, `putBakedFrame` removes the `.part` and touches the target.
   - `pruneBakedFrames` removes `.part` files older than 60 s.
   - Test: in `test/engine-bake.test.ts`.
4. **`formal/frame-disk/FrameDisk.tla`, its `.cfg` files and `check.mjs`; `pnpm verify:frame-disk`.**
   - With every switch on, the model passes: 2,263,450 distinct states in about 1 minute.
   - Turning off each of MarkRead, CheckStamp, AskAgain, ForgetGone and WantPaused breaks its invariant (KeepNames off breaks nothing, since the stage clears memory with each stamp; the code keeps it as a guard), as listed in check.mjs EXPECT.
   - CI's `formal (frame-disk)` job confirmed every config gives its expected result (the ForgetNames config, which broke nothing, was removed in 25a814cff).
5. **`docs/decisions/media.md`:** the read-ahead paragraph is updated.

## Not done yet (next steps)

1. **Read ahead while paused (WantPaused in the model).**
   - Not implemented in `studio/ext/moga-native/src/stage.rs`. The `cache.want` loop near line 1517 runs only while `playback.playing()`.
   - Change it so that while paused it also wants the frame at the playhead and the next half second.
   - In the rest-fill branch (near line 1586, `heavy.to_fill`), skip the fill and schedule the ticker about 30 ms later while `cache.reading_back()` is true. Otherwise frames that are on disk get redrawn.
   - Paused draws already try `show_place` first, so a frame read back is found by its place.
   - The model counts this as required: the ColdPlay config. `FrameCache::reading_back()` exists but nothing calls it yet.
2. **Engine tests.** Add the three tests that reproduced bugs on BEAR-PC:
   - a stale-stamp read is taken in;
   - a frame written after a miss is never read again;
   - a pruned frame is never written again.

   The measurement session on BEAR-PC has their code. Put them in the frame_cache.rs tests module.
   - `a_frame_kept_on_disk_is_shown_again_after_a_reopen` with the `std::fs::metadata` fix passes on BEAR-PC (Windows).

3. Edit the PR 2284 description to cover items 2 and 4 above and the Windows test fix (`std::fs::metadata`, not `DirEntry::metadata`). The PR body says CI then merge; the real merge rule is the one above.
4. **BEAR-PC retest** (RTX 3090, Windows; reach it through this thread's Remote Control session; measure only, never push).
   - Measure on the new head:
     - second pass of the star project, all hits: average frame time and read-ahead time (before: 96 ms per frame);
     - first pass of the blur project;
     - after a reopen: read and written counts, and the number of `.part` files (before: read 359, written 362, 276 `.part` files);
     - a video project with cuts: whether cut waits grew.
   - At the time of handoff, BEAR-PC was comparing f876b9500 against 11026b7e8 for read_ahead only, about 70 minutes, with a busy marker.
   - Rules: wait for other threads' `BEAR-PC-BUSY-*` markers, and never delete other threads' markers.
5. Unverified so far:
   - whether sound stays muted while exact mode slows (#2162);
   - why the edge pixels of a cached frame differ by up to 1 from a redrawn one after a rename while playing.
6. Known gap the model leaves out: a file overwritten in place and then restored with its old size and modification time would bring back its old stamp, and frames drawn in between could be stale. This is documented in the model header.

## BEAR-PC measurements of PR 2284's read_ahead change (f876b9500 → 11026b7e8)

Average frame interval (33 ms = 30 fps):

| Project                | Pass                        | Before          | After           |
| ---------------------- | --------------------------- | --------------- | --------------- |
| 50,000 stars           | second pass, all cache hits | 103 / 116 ms    | 34 / 34 ms      |
| 50,000 stars           | first pass                  | 162 / 176 ms    | 73 / 66 ms      |
| 50,000 stars + 1 video | second pass, all cache hits | 112 / 113 ms    | 43 / 42 ms      |
| 15,000 stars + 14 cuts | first pass                  | 70 / 68 / 63 ms | 45 / 44 / 43 ms |
| 640 blurred shapes     | first pass                  | 54 / 56 ms      | 50 / 51 ms      |

Cut waits:

- A plain 4K film of cuts did not change: about 2 ms at a cut, 4 ms at most.
- In the stars + cuts project, the frame at a cut went from 53 ms to 32 ms.

9. **Read-ahead is still costly in heavy projects with video.**
   - 50,000 stars + 1 video, all cache hits: still about 36 ms of read-ahead per frame.
   - Stars + cuts, first pass: 17 stalls over 100 ms (22 before). One read-ahead takes up to about 150 ms, probably `preroll_from`'s bisection to find where a cut starts.
   - Regression to check: stars + cuts on the second pass (all cache hits) now has 2 stalls (118 to 134 ms); before the change it had none. Each of the 3 lead times is re-sampled every 0.125 s, so at 30 fps about 3 frames in 4 sample a whole `frame_lay`.
   - Other options: work out every cut once per edit and keep them as a list.
   - Fix: sample only the video items for read-ahead. That needs a sampling path in `engine/format` that evaluates just the Video nodes and the times of their ancestors, not the whole tree. Also skip read-ahead when every frame in the window ahead is already held by the frame cache.

Next on BEAR-PC after PR 2285's test finishes (about 1 to 1.5 h): on 25a814cff, close and reopen, replace a video, and a 60 s film that does not fit in memory.

## BEAR-PC retest of 25a814cff (passed for what it fixes)

- A play after a reopen wrote 5 new frames (was 363). 0 leftover `.part` files (was 58).
- 50,000 stars + 1 video after a reopen: 43 ms per frame (was 119 ms).
- 60 s film of 15,000 stars, first pass: 34 ms (was 60 ms).
- Replacing a video after a reopen: no old frames were read from disk.
- The 3 engine tests written on BEAR-PC (stale-stamp read, ask again after write, write again after prune) failed before the change and pass on it. Their code is on BEAR-PC and is not in the PR yet (step 2).
- A plain 4K film of cuts still plays at 30 fps.
- Not covered yet:
  - Reading back after memory overflows was not reached in the Studio, because the 60 s film still fit in memory.
  - Whether sound is muted while exact playing slows is still unverified.
  - Occasional 1 to 2 s stalls at random places, both before and after the change. The draw time at those moments was normal, and the cause is not known.

10. **(New) Disk writes slow down as the folder grows.**
    - `putBakedFrame` → `pruneBakedFrames` lists and stats the whole folder on every PUT: 32 ms at 1,200 files and 130 ms at 5,000, and it blocks the server meanwhile.
    - In the 60 s film's first pass, writes fell behind after about 40 s: 411 skipped, and about 230 frames were still not on disk after two passes.
    - Fix: keep the folder's total in memory (add on put, subtract on remove), and scan only when the total is over budget. Fill skipped frames while paused.
11. Before a video first appears there is a stall of about 0.5 s, about 1.4 s ahead of it, before and after the change. This is `preroll_from`'s bisection sampling the whole composition, and is the same fix as item 9.

12. Details for items 9 and 10, and for step 1:
    - Item 10: cost per prune at 100 / 600 / 1,200 / 1,800 / 5,000 files is 4 / 17 / 32 / 47 / 130 ms. Model the fix on `disk::Folder`: scan the folder once, keep a running total, and when a write replaces a file of the same name, count the difference in size.
    - Item 9 (starclip): the video appears at frame 180. The read-ahead at frame 138 takes 461 to 478 ms even with every frame cached; this is the bisection that runs when a cut is first seen 1.5 s ahead.
    - Step 1: after a reopen, frame 0 of a play took 103 ms: 34 ms of read-ahead and about 69 ms more. While paused that frame is kept under its `content_key`, so playing cannot find it by its place key, and it is sampled and hashed again. Fix: after a paused draw, also register the frame under its place key, or look up by place first.
    - To test reading back after memory runs out in the Studio, BEAR-PC needs a way to set a small ledger limit (for example an environment variable). None exists yet; one could be added for tests.

Merge state: do not merge PR 2284 yet. The person's rule needs no gaps, and the model's WantPaused rule (step 1, reading ahead while paused) is not in stage.rs. Suggested order: step 1, item 9, item 10, then retest and merge.

## New asks from the person (not started)

7. **The Preview Panel's progress bar jumps back during playback**, while the timeline panel's playhead does not. The person doesn't want to see this jump in the UI.
   - Find the cause before changing anything.
   - Where to look: `studio/features/native-stage.tsx` turns the stage's `time` events into `t` (around lines 430 and 493).
     - Exact playing holds the film back, and the pace slows it (#2162). The stage's `time` then lags the clock that the bar may extrapolate from. A held or slowed frame could pull the bar back.
     - A `pause` sets `t` to `now`.
   - Compare with how the timeline panel's playhead follows time. It doesn't jump.
   - Likely fix: the bar shows only the film time the stage reports, and never moves backwards while playing, unless there is a seek or a loop.
8. **Cache strip under the timeline ruler.** The person wants the blank row under the timeline's time ruler to show which frames are cached: green for the memory cache, blue for the disk cache.
   - It does not exist yet. The header of `studio/features/timeline-panel.tsx` mentions a "cache bar", but `timeline-ruler.tsx` has no cache code.
   - Needs:
     - the engine to report which places are held (`FrameCache::holds_place` for memory, the disk tier's `written` / on-disk names for disk);
     - a stage event, say `cached` with ranges, sent in batches and not on every frame;
     - the strip drawn in the ruler.
   - Follow the Studio PR rules: before and after screenshots, light and dark.

## Gotchas

- Nightly rustfmt is missing: run `cargo fmt` (stable), then `git checkout engine/src/bin/moga-gpu.rs`.
- Run `pnpm exec oxfmt` on TS files.
- Threads need a `// sched: <class> via <account>` note (`scripts/sched-lint.ts`).
- The disk tier is `#[cfg(not(target_arch = "wasm32"))]`.
- PRs that change UI files without visual changes need the `no-visual-change` label.
- Do not run the full TS test suite on the person's machine: `test/projects.test.ts` opens Finder.
- The old branch `claude/project-thread-6jkxy1` has diverged on the remote. Use the branch above.
