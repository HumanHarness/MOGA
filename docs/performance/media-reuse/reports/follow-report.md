> 历史记录，按当时版本解读。当前合入状态、测试范围及附件清单见 [交接文档](../README.md)。本地路径已脱敏，部分外部文件仅作记录。

## Why the change

People importing several large clips can now see and cancel proxy work, give the next shot priority and choose the preview quality their device can sustain.

## Risk

- High. This changes local cache identity, the native live reader, project preferences on this device and scheduling across windows served by one process.
- A bad selection can cause a slow start, an incorrect frame, repeated work or a format that the player cannot read. Existing cache entries without a verifiable fingerprint are misses and can cost disk space during regeneration.
- Roll back this layer alone to #1460 (`4656f209`) with `git revert -m 1 <merge-sha>` for a merge commit. It deploys independently of any service change. The previous code ignores the new variant directories and local preference files. No project document, original media or cloud migration is required.

## Special things to note

- The render pipeline owns admission, memory reservations, cancellation, terminal states and cleanup. Browser playback uses H.264 or the original. The native player offers ProRes Proxy and DNxHR LB only after an encode and read test. Manual settings stay in force. Pausing adds no automatic switch to full resolution.
- Verification results and remaining acceptance work are below.
- Design review: The preview quality panel shows playback preference, size and supported format. A compact progress indicator identifies ongoing work. Its explanation distinguishes waiting from failure and offers the appropriate action. Checked zh-CN in light and dark at 1440 × 900, including arrow keys, Enter and Escape. Other locales did not receive a visual review.

## Change outline

```text
import / create_proxy / playhead demand
  → identify the source revision, size and format
  → reuse a job or admit a new one within the process budget
  → run FFmpeg, report progress, validate and publish the completed variant
  → pin it for a live reader, release on close

proxy_settings → per-device preferences → preview selection
jobs / cancel  → Studio progress, reason and retry
stills / Pace::Every → original media
```

### Checks and measurements

- `pnpm check` exited 0 on the final commit in WSL Ubuntu, with a render retry caveat. Format, lint, types, format Wasm, doctor, all 2,082 ordinary tests, all 11 example projects and the UI performance checks passed. The suite restricts one WebKit test to macOS. The two file-cache suites used a temporary local memory filesystem for distinct sub-tick write times after the WSL clock coalesced writes and the Windows mount timed out. No checks were disabled or timeouts extended.
- The render step had 179 passes, three proxy failures and one macOS-only skip. The built-in retry ran the helper `test/slow-test.ts` by itself. We manually reran the three actual suites. Under WSL, the first two direct runs passed 19/21 and 20/21. Two standalone runs of the same NVENC command took 71.8 s and 2.2 s. WSL FFmpeg processes were observed waiting on `p9_client_rpc`. The 21 tests passed with the same NVIDIA driver libraries loaded from temporary local Linux storage. A final run with the default WSL driver path passed 20/21 with a 90 s timeout switching variants. This environment remains unreliable.
- Windows `cargo test --release --manifest-path engine/Cargo.toml -- --test-threads=2` passed 110 tests. `node scripts/tests.ts render test/playback.test.ts test/references.test.ts test/proxy-formats.test.ts` passed 21/21. Studio `nsh test` on `test/proxy.test.tsx` passed 4/4 on each of the web and desktop headless targets. A separate resize-preview assertion (100 vs 50) also fails on #1460. A Windows MCP job retry timed out under load, and the full WSL render suite passed that test.

On the final Windows tree the rotated variable-frame-rate and anamorphic format tests both passed. Rebuilding the 18 NVENC proxies from an empty cache produced identical files to `dbd77e72` in 18/18 byte comparisons. The Windows playback measurements below used `dbd77e72`. The two subsequent commits affected generation and export preflight. They left live playback code unchanged.

On Windows (RTX 3090), before the FFmpeg compatibility fix, 36 requests produced 18 distinct 1280 × 720 H.264 jobs with NVENC. Peak observed concurrency was two. Two ten-frame 4K FFmpeg exports (same source at four offsets and a nonzero cut) matched the base MP4s byte for byte both during encoding and after publication, 4/4 comparisons.

A 12-second 4K H.264 30p source was proxied at 720p and read by the native release reader. Each round sought 120 shuffled frames per format. All 720 requests matched the reference. Other checks were active, so treat the timings as observations on this machine.

| Format       |      Bytes | Reader                    | Round 1/2 p50 ms | Round 1/2 p95 ms |
| ------------ | ---------: | ------------------------- | ---------------- | ---------------- |
| H.264        |  6,765,598 | Media Foundation hardware | 19.20 / 18.43    | 49.46 / 49.71    |
| ProRes Proxy | 28,400,542 | FFmpeg                    | 99.25 / 103.18   | 123.17 / 163.17  |
| DNxHR LB     | 29,492,108 | FFmpeg                    | 79.39 / 82.23    | 114.98 / 116.30  |

These results support keeping the two intraframe formats opt-in.

### Windows paired playback

BEAR-PC, RTX 3090, D3D12 AutoVsync, release, 1920 × 1080. Five alternating pairs per case with completed 720p proxies. These runs overlapped other checks. Each due composition frame counts once if one draw had all active tracks correct. Missing draws count against the denominator. Each cell gives all five percentages in run order.

| Input                    | #1460                                 | This branch                           |
| ------------------------ | ------------------------------------- | ------------------------------------- |
| H.264 30p ×6, 285 frames | 100 / 100 / 100 / 100 / 61.05         | 58.60 / 100 / 99.65 / 100 / 98.25     |
| H.264 60p ×4, 570        | 99.82 / 99.82 / 99.82 / 99.47 / 99.82 | 99.65 / 99.82 / 63.51 / 99.65 / 99.65 |
| HEVC 60p ×2, 570         | 99.82 / 99.82 / 96.14 / 99.47 / 99.82 | 99.65 / 99.65 / 99.82 / 99.82 / 99.65 |
| Nonzero cuts, 300        | 100 / 95.67 / 96 / 97 / 30            | 100 / 69.67 / 99.67 / 100 / 100       |
| Six-second loop, 285     | 100 / 98.95 / 99.65 / 71.93 / 100     | 100 / 96.14 / 100 / 100 / 100         |

Both builds had long gaps in submitted draws. The new 60p ×4 outlier instead had two missing frames and 206 late frames, with one track behind. The base hit 12/12 first cuts four times and 0/12 once. The new build hit 12/12 four times and 6/12 once. On the four complete new runs the first-draw sample p95 ranged from 0.075 to 0.590 ms. Incomplete runs have no valid p95. No speedup claim.

After the full check stopped, two more pairs per case gave the following percentages. Other machine activity was uncontrolled.

| Input           | #1460         | This branch   | Missing draws on this branch |
| --------------- | ------------- | ------------- | ---------------------------- |
| H.264 30p ×6    | 100 / 100     | 65.96 / 100   | 87 / 0                       |
| H.264 60p ×4    | 99.65 / 99.82 | 99.82 / 99.65 | 1 / 2                        |
| HEVC 60p ×2     | 99.65 / 99.82 | 99.82 / 73.33 | 1 / 147                      |
| Nonzero cuts    | 97.33 / 88.67 | 100 / 100     | 0 / 0                        |
| Six-second loop | 100 / 98.60   | 100 / 100     | 0 / 0                        |

First cuts were 12/12 and 10/12 on the base, 12/12 twice on this branch. The new first-draw sample p95 was 0.069 / 0.316 ms and first correct sample completion p95 was 8.105 / 3.448 ms from the target time. Playback still had 2.93 s and 2.45 s gaps in draw records on the two outlier runs. Their preceding samples took 0.105 and 0.062 ms. The traces cannot attribute those gaps. No future frame was recorded in either batch.

### Mac mini and FFmpeg compatibility

On the M2 Pro with unmodified FFmpeg 9.1, `dbd77e72` failed all 26 proxy jobs because the encoder rejected `-enc_time_base -1`. Passing the stream's rational time base from the existing probe fixed the failure. The native format probe also passes its generated input's time base. This avoids version detection and preserves variable-rate presentation times. The follow-up test used a temporary snapshot with the exact `b707a4e4` tree (`03e7b47338b69f84c42fd7cee0eaf640f4267be0`), without an FFmpeg shim.

- Proxy tests went from 13/15 to 15/15. All 26 cold jobs completed via VideoToolbox at 1280 × 720. The engine passed all 107 release tests before the export guard. Both WebKit and Chromium sparse bake tests passed on macOS.
- The paired 4K FFmpeg exports matched #1460 byte for byte. The Mac release playback comparison used two runs of each case at 1920 × 1080 with vsync. Base and final build were measured separately. The base had 4,000/4,020 all-track hits, the final snapshot 4,005/4,020. All 15 final misses had no draw. All 52,677 observed track samples returned 1280 × 720 and none was incorrect.
- Final two runs respectively: H.264 60p ×4 567/570 and 568/570, H.264 30p ×6 284/285 both, HEVC 60p ×2 568/570 both, nonzero cuts 299/300 both, same-source loop 284/285 both. All 12 first cuts hit twice, first sample p95 0.910 / 0.900 ms. These runs do not establish a speed difference.

### Export protection

Removing an original file exposed an existing silent failure in the native CLI. Both #1460 and the first version of this PR successfully wrote the same 5,391-byte blank MP4 on a missing four-track source. Commit `41c59d8f` checks the distinct video files referenced by the selected frames before opening the output. It reports the first affected frame and file, leaves an existing destination intact and does not open preview readers. This check covers missing or unreadable files at the start of export. It cannot prevent a file from changing later.

- Windows release tests 110/110 and Mac release tests 108/108 passed, including the new test for an unavailable video at a later cut. Both machines refused missing input without replacing prior output. A Windows run with a completed proxy and no original exited 1 without publishing a file.
- Both ten-frame 4K MP4s (four offsets at 0–9, nonzero cut at 116–125) matched #1460 byte for byte in 14/14 final Windows comparisons. The seven cases were H.264 ready, ProRes Proxy selected, DNxHR LB selected, encoding, cancelled, failed marker publication and stale source fingerprint. The professional-format selections used the shared source and kept H.264 variants available for the other clips. Encoding advanced during both concurrent exports. The cancellation reached a terminal state in 8 ms in one trial.
- A Mac snapshot with the exact final tree `6abdc5da19f92a4f113b45527ab7fc89d191c5de` passed both full-file FFmpeg 9.1 comparisons against #1460. Timing of the diagnostic follows the sampled list. A video with its own start of 0.5 s is already present at frame 0, while a group starting at 0.5 s introduces it at frame 15. Both versions produced the same lists.

### Before marking ready

- Isolate long Windows gaps between draws and the one-track delay before accepting the 98% target and 12/12 first cuts. Keep the raw and short loop cases in #1399 visible separately.
- Measure input-to-draw p95 and late-frame deltas during active transcoding against background work disabled. The general UI check does not establish this budget.
- Resolve the resize-preview assertion separately or establish a stable comparison of the existing fitted-size label.
