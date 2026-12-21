# Preview play bar

The preview passes `playing()` to Slider. While playing, the handle and both track segments share a position interpolated between confirmed samples for at most 1/15 s. A hold ends at the last report. A backwards jump, pause or change of range aligns immediately. A control with no playback signal follows its supplied value.

Run `node --import ./test/home.ts --test test/playbar.test.ts test/time-view.test.ts` with `MOGA_FILE_MANAGER=off`. The controlled display clock holds frame 30 for 200 ms, reports frame 31 and checks the intermediate and settled positions. Seed 2232 exercises 2,000 operations including holds, slow frames, jumps, switches and disposal. Seeds 2355 through 2366 exercise 3,600 more operations.

Run `node formal/play-bar/check.mjs`. The model uses sample intervals as abstract units and fair display ticks. The wall-clock control violates Forward. The bounded version checks forward progress between resets, the two-interval bound, alignment on pause and eventual settling. This model covers the handle independently of the stage clock and GPU.
