# What a computer needs: how it is measured

Two answers, measured separately (#2381): the least memory an export finishes in, and the computers a preview keeps up on. `scripts/bench-devices.ts` makes the projects, runs them and judges them. Its `LIMITS` were set before the first measurement. Changing one means measuring every computer again.

A cap on MOGA's memory (Settings) says nothing about the memory a computer needs, so it never stands for a smaller computer.

## Projects

20 s at 30 fps, each at 1920×1080 and 3840×2160. The H.264 and HEVC clips hold 20 and 60 Mbps throughout, as a camera does: the encoder is given the rate as a limit too, over a buffer of one second.

| Project | Kind           | What it holds                                                                          |
| ------- | -------------- | -------------------------------------------------------------------------------------- |
| `cut`   | simple, native | one H.264 clip after another, a title, sound                                           |
| `stack` | heavy, native  | four clips at once (H.264 twice, HEVC 10-bit, ProRes 422), a blur, moving parts, sound |
| `page`  | web            | one H.264 clip after another under an animated `Html` page, sound                      |

Make them once, with an ffmpeg that has x264 and x265, then copy the folder to every computer. Each result carries the project's fingerprint, and the table never mixes two.

```sh
node scripts/bench-devices.ts make --out ~/moga-devices
```

## Before a run

- Nothing else runs on the computer: no build, no other test, no sync. Power connected, display awake, its usual refresh rate.
- Note anything the script cannot read: the display's size and rate, the power mode.
- Use a release build with CEF, which the `page` projects need, made from this checkout: its commit is what the results record. engine/README.md says where CEF comes from. On Linux add the app's FFmpeg (`libav-static`, scripts/linux-ffmpeg.sh), or decoding is not what people get.

```sh
cargo build --release --manifest-path engine/Cargo.toml --features cef --bin moga-gpu --bin moga-play --bin moga-media
```

## One command

```sh
node scripts/bench-devices.ts run --projects ~/moga-devices --out ~/moga-devices-results --reference ~/moga-devices-reference --play engine/target/release/moga-play --media engine/target/release/moga-media
```

It takes every export and preview below, project by project, and writes `results.jsonl` and `report.md` into the folder. `studio` and `watch` are then done by hand.

Ctrl-C gives the computer back at once, and `--minutes 60` does so after an hour. The run under way is thrown away, the ones before it are kept, and the same command goes on after them. It goes on only with the same build and projects: check out another commit and it starts again. Each run is written down once, so one that failed stays failed.

A project that cannot be measured on the computer is named, is no result, and does not hold up the others.

## Export

```sh
node scripts/bench-devices.ts export --projects ~/moga-devices --out results.jsonl --reference ~/moga-devices-reference
```

Each project is exported three times cold (a fresh copy of the project, an empty MOGA home) and three times warm. The reference exports come from one computer, once, with `--keep ~/moga-devices-reference`; a person watches them before they count.

A run passes when it finishes, has all 600 frames, is 20 s long, has sound, matches the reference's frames (32 dB at the worst of seven, among them the cut's two sides) and fills at most 256 MiB more swap. Speed is recorded and never fails a run.

On a Mac the GPU uses the computer's own memory, and the memory recorded holds it. Elsewhere the graphics card's memory is its own and is not in the number.

To measure without the GPU, hide it from the system (on Linux `CUDA_VISIBLE_DEVICES= WGPU_BACKEND=vulkan VK_DRIVER_FILES=<lavapipe's>.json`; without the backend named, NVIDIA's OpenGL driver is taken, which cannot draw it) and keep the results in a file of their own.

## Preview

The engine's player measures drawing and decoding in a window, on the preview's own code:

```sh
node scripts/bench-devices.ts preview --projects ~/moga-devices --out results.jsonl --play engine/target/release/moga-play --media engine/target/release/moga-media
```

A run passes when 99% of the film's frames are shown, 99% of the clips' and pages' frames are the ones due, a jump in a clip takes at most 200 ms (the 90th percentile of 40 jumps all over it, in the slowest clip) and swap grows by at most 256 MiB. A run that drew nothing is an error, never a result.

Sound and memory given back are the Studio's own. Start it with `RUST_LOG=moga_native=info` and its output in a file, then play each project to its end three times. Before each play, close the project and delete its `out/baked/engine`: frames played once are kept there, and playing them again decodes nothing.

```sh
node scripts/bench-devices.ts studio --log studio.log --project cut-1080 --out results.jsonl
node scripts/bench-devices.ts watch --pid <the Studio's>,<its server's> --project cut-1080 --out results.jsonl
```

A play passes when it skips at most 1% of its frames, 95% of the new frames come within one and a half frames of the last, and the sound is never moved to catch up with the picture. The Studio passes `watch` when it gives back all but 200 MiB after the project is closed. Its server outlives it, and on macOS and Linux is not its child, so name both (the server's pid is in `serve/serve.json` of the MOGA home); pages are drawn by the server. Close the project in the Studio, with Remove from list on the start screen: asking the server to forget it leaves it open in the window.

## What a result may be called

```sh
node scripts/bench-devices.ts report results-*.jsonl
```

- **Passed**: three runs or more, none of which missed a limit. One miss fails the row.
- **Lowest tested**: the smallest computer that passed. It is the claim to make. **Minimum** needs more: the next size down, of the same kind, tested and failed.
- **Recommended for preview**: passed `preview`, `studio` and `watch` for that kind of project and size.
- **Not tested**: said in those words, for every kind and size without a row. No result is carried over to another GPU maker, system or project.

The website's text is drafted from the table and shown to the owner before it is published.
