# Handoff: play the native stage on the display clock and the sound card's clock (MOGA #2225, #2226, #2227)

## Where things are

- **nsh** (HumanHarness/nsh): branch `claude/project-thread-53aen6`, draft PR #11. Head `45a3f36`, which includes nsh `main` at `714e798`.
  - Adds `GpuFrame::shown_at` (when the frame reaches the screen), `GpuFrame::keep` (keep the frame on screen, submit nothing) and `GpuViews::set_display(shown, period)`.
  - macOS: `crates/nsh-platform-macos/src/{surface,gpu_view}.rs` take the time from the display link's `targetTimestamp`.
  - Windows: `crates/nsh-platform-windows/src/gpu_view.rs` predicts it with `display_target()`, from `DwmGetCompositionTimingInfo`: the next vertical blank plus one refresh.
  - Docs: `docs/dev/gpu-views.md#display-timing-and-kept-frames`.
  - CI: green.
- **MOGA** (HumanHarness/MOGA): branch `claude/project-thread-53aen6`, draft PR #2232, base `feature/wgpu`. Head `5fc55247`.
  - Pins nsh at rev `45a3f36` in `studio/ext/moga-native/Cargo.toml`.
  - `stage.rs`: `animating()` while playing, `frame.keep()` for a display frame within the film frame already shown, the film's time taken at `shown_at`. `Ticker` is kept only to wake the resting preview for cache fills.
  - `sound.rs`: `CardClock` (smoothed by 1/16 per buffer), `Speaker::heard`, `State::moves`/`start`, and a corrections counter.
  - `engine/src/playback.rs`: `Playback::follow`.
  - `play_stats.rs`: one log line per play, `stage play: …`.
  - Decision record: `docs/decisions/media.md#clocks`.
  - Also fixed: `a_tune_is_set_in_place_whole_or_not_at_all`, which already failed on `feature/wgpu`.
  - All moga-native tests and the engine's playback tests pass on Linux.
  - CI on `5fc55247`: `web` failed in "two tabs: each hears the other…", a web sync test. This PR's diff is Rust and docs only, so it is unrelated. A rerun of the failed job could not be started because the workflow was still running. Rerun it once: `gh api -X POST repos/HumanHarness/MOGA/actions/runs/50583641879/rerun-failed-jobs`.

## Measured so far (Mac mini, 144 Hz)

- The nsh branch's macOS clippy is clean.
- jank.py, 2 rounds before and after: animation and scroll gaps p50 / p95 / max are 6.95 / 6.95 / 13.9 ms both times, so no regression. Median startup was 416 and 413 ms before, 405 and 357 ms after.

## Left to do

1. **Playback measurement on the Mac mini.** A Remote Control session (`~/code` on DoodleBeardeMac-mini) queued it, waiting for the machine to be free (load was about 24).
   - What it covers: 3 compositions (track composition with sound, without sound, a layer/exact composition), before and after, 2 plays of 60 s each.
   - Before = `feature/wgpu` `f876b950` with nsh `714e798`, plus `play_stats.rs` copied in.
   - Its local clones are under `~/code`. Check there for results.
   - Gotcha: the macOS dev host (`nsh run`, `nsh test`) shows only `nsh` and `js` info logs and ignores RUST_LOG (DevLogger in `crates/nsh-platform-macos/src/dev.rs`). To see the `stage play:` line, rename its log target locally to one starting with `nsh`. Do not commit that rename.
   - Gotcha: driving playback with Space while the mouse is over the preview turns it into the hand tool. Use the play shortcut instead.
2. **Same measurement on BEAR-PC (Windows)**, plus jank.py before and after. First build-check the Windows backend: `cargo clippy -p nsh-platform-windows -p nsh-windows-host -p nsh-windows-app -p nsh-extra --all-targets --features nsh-extra/speech` on the nsh branch. It was never compiled for Windows; check `display_target()` in `gpu_view.rs` closely.
3. Add the numbers to both PR bodies: the Performance section of nsh #11, and Verification in MOGA #2232.
4. **Before merging**: merge nsh #11 first, then re-pin MOGA's `Cargo.toml` nsh rev to the commit it lands as on nsh `main`, then move MOGA #2232 out of draft.

## Things to watch

- Windows `shown_at` is a prediction (vertical blank + one refresh for DWM). If A/V offset is measured (a flash-and-click clip, or presentation logs), adjust it there.
- Linux, iOS, Android and web tell no display timing yet (`shown_at` is `None`). The stage then falls back to the render instant.
- In real time with sound, the stage follows the card only after the play's first drawn frame (`playback.started()`), so a seek never takes the card's stale clock.
