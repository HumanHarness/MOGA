# Preview play bar

The timeline ruler reads the playhead directly. The preview used the same samples but animated between them at one second per second. After more than two 30 fps frames of drift it restarted at the reported position. Exact playback can hold or slow. PR #2232 (5fc552475) changes the native display and audio clocks and leaves this animation in place.

The fix draws the handle and both track segments from the same sample as the ruler. It accepts backward samples immediately, including seeks and loop starts. The existing Studio sampling limit (15 updates per second) now applies to the bar too. No stage event, listener or timer is added.

## Controlled replay on BEAR-PC

Run `node --import ./test/home.ts --test test/playbar-follow.test.ts test/time-view.test.ts` with MOGA_FILE_MANAGER=off. The test runs the Slider TSX with a simulated linear display clock. On a 1000 px track spanning 10 seconds, hold frame 30 for 200 ms and then report frame 31 at 30 fps.

| Position in pixels      | Start | Before report | After report |
| ----------------------- | ----: | ------------: | -----------: |
| Ruler at the same scale |   100 |           100 |       103.33 |
| Slider from d3b18b363   |   100 |           120 |       103.33 |
| Slider after removal    |   100 |           100 |       103.33 |

Both tests failed with the baseline Slider and pass with the change. Seed 2232 exercises 2000 operations from play, hold, slow, advance, pause, seek, loop, switch, end and unmount. The harness supplies the resulting samples, checks the handle, counts effect registrations and checks for running animations after disposal. This covers presentation, not the native transport or a mounted Studio session.

Run `node formal/play-bar/check.mjs`. TLC finds a backward correction with prediction enabled (60 distinct states). Following samples satisfies Forward and Together (27 states). Place resets the baseline for intentional repositioning.
