# Studio Metal trial, 11 December 2026

Keep the Studio page preview as the default for this scene. The lower CPU use in these two six-second resource trials warrants further opt-in measurements. Both paths delivered the full 360 source-correct timeline frames with the five-character MMD layer. The native path used 17% fewer core-ms per submitted frame with MMD and 52% fewer without it. This experiment supports the fixture's four video tracks and top code layer.

## Real Studio on M2 Pro

MOGA 741cc82f, custom NSH 0.9.0 desktop development host, macOS 27.2.1, active 2560 × 1440 display at 144 Hz, 1× backing scale. The Studio content window measured 1440 × 900 and its stage measured 694 × 390. Each run played 26–32 s at 60 timeline frames/s from four 3840 × 2160 PQ sources, full motion and resolution, with proxies and playback baking disabled. The display-observed runs alternated surfaces within each scene. Resource trials were collected separately. Each cell represents one six-second run with the observer and one fresh six-second run for resources.

| Scene                 | Studio surface         | Exact frames, 4/4 sources | Presented Metal frame IDs | Display crop changes in 6 s | Empty 60 Hz display bins | CPU core-ms/frame | Peak footprint MiB |
| --------------------- | ---------------------- | ------------------------: | ------------------------: | --------------------------: | -----------------------: | ----------------: | -----------------: |
| Four tracks + effects | WK page                |                       360 |               unavailable |                         429 |                       13 |             11.59 |              1,968 |
| Four tracks + effects | Metal                  |                       360 |                       360 |                         361 |                       11 |              5.51 |              1,884 |
| Same + keyed MMD      | WK page                |                       360 |               unavailable |                         431 |                        8 |             12.61 |              2,301 |
| Same + keyed MMD      | Metal + transparent WK |                       360 |                       360 |                         685 |                        0 |             10.43 |              2,048 |

All four audited runs covered the interval, passed the front-window checks and matched the parked stage on the actual display at both ends. Four-track and MMD native had zero missing presented IDs in the audited runs. Respectively 47 and 16 presentations landed after the end of their own 16.67 ms timeline slot, measured from the playback origin. Page time replies missed that deadline 23 and 12 times. WebKit does not expose drawable receipts for the page. ScreenCaptureKit counts each change in the downsampled displayed stage. Independently updating layers, display phase and sub-frame sampling account for a different quantity from unique timeline frames. The sampled largest display-update gaps were 34.74/27.80 ms (native/page, effects) and 20.85/27.80 ms (MMD).

The resource runs yielded 360/360 exact frames on both arms. Native presented 359 frame IDs inside the half-open effects window and 360 inside the MMD window. The CPU denominator is submitted source-correct frames. Physical footprint and CPU include NSH and attributable WebKit/decoder helpers, sampled around every 250 ms. The service and observer run separately. Short-lived work between samples and shared memory affect these estimates. Each arm has one resource run per scene.

## Held-frame and model checks

At frames 1560 and 1920, all four selected source samples matched the independent packet index. Every native playback frame matched the AVAssetTrackSegment-adjusted source PTS on all four tracks within 0.1 ms. The page reported decoded timestamps and source identities. With MMD both arms produced 359 distinct model times during playback, all with keyed camera parameters, rendered triangles, bones and a finite sampled quaternion. P95 pose lag was one timeline frame. The held model times were 6 and 12 s on both arms.

At 26/32 s the full-stage ICC-converted sRGB PSNR was 39.22/38.78 dB without the model and 32.67/32.68 dB with it. The model-on versus model-off difference masks (any RGB channel changes by at least 12/255) had intersection-over-union of 0.984/0.981 between arms. Background outside their union measured 39.34/38.75 dB. These are composited SDR screenshots. The alpha check measures the visible silhouette and preserved video behind it.

The audit sampled the actual display cropped to the stage and checked the target window's PID, bounds and foreground order. The largest gap between foreground checks was 29.3 ms. Display-sized Dock and Notification Center placeholders with at most 4 KiB backing were ignored. At both holds, the visible 16 × 9 RGB block means agreed with the window capture within 1.6/255 mean absolute error. The output directory records both screenshots and the complete pixel-change and visibility series. No camera or physical scan-out measurement was made.

[Reviewed Studio windows](https://media.botharness.ai/pr/0865d9133b7b/c84ef1b44194d3d2ceb4b0ba4456dfddf2aa704e07d8111c17a33721461d107f.png) · [Reviewed 26 s and 32 s stage comparisons](https://media.botharness.ai/pr/0865d9133b7b/cae642cbfdf7b4a28d83e71cdc6fb8f96bc14bffbf2b54c507b5d8cd07b497c5.png)

## Independent AppKit host

The original binary produced a valid WK run. Its native arm aborted on an NSScreen object identity change. Rebuilding the same prototype with a stable screen-number comparison retained the refresh-rate guard. Its 696 × 391 independent window gave the following six-second trials.

| Scene                 | Page exact frames | Metal exact / presented | Single-window pixel changes, page / Metal |
| --------------------- | ----------------: | ----------------------: | ----------------------------------------: |
| Four tracks + effects |               353 |               360 / 360 |                                 424 / 361 |
| Same + MMD            |               353 |               360 / 360 |                                 429 / 664 |

The Studio report excludes this independent host. It also excludes early Studio attempts that showed the release dialog, the loading cover or a reused drawable. In particular, directly calling the renderer repeatedly with MTKView.currentDrawable gave 360 submissions and zero presented receipts in Studio. Driving MTKView.draw and rendering in its delegate advances the drawable.
