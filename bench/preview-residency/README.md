# Composite frame residency experiment

The decoded-frame follow-up uses the Stage host and a separate 60 Hz pointer clock. [Runs and measurements](references.md)

The RGBA, disk and renderer instructions below refer to commit `b7223bcd`.

Base: the scrub state machine in #918 at `6146c31b`. The opt-in Stage query
`frameCache=ram` retains exact, previously displayed composite pixels under
a 32 MiB LRU budget. `frameCache=ram-small` uses 8 MiB. A normal Stage URL
runs the original segment path. The cap counts RGBA bytes per Stage.
The decoder, canvas, browser and page memory are additional.

| Event                                                              | Preview response                                            | Change in storage                                              |
| ------------------------------------------------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------- |
| Target has an exact decoded frame in the current variant           | Paint it immediately                                        | Refresh its LRU position                                       |
| Only the published second exists                                   | Use the live fallback until the requested sample is decoded | Admit the exact displayed pixels if they fit                   |
| The second is missing or unreadable                                | Draw live                                                   | Drop that second's RAM frames on index removal or read failure |
| RAM reaches its byte cap                                           | Evict the least recently used frames                        | The existing disk segment already backs those pixels           |
| Document, group or scale changes, or Stage releases idle resources | Resolve against the active view on the next request         | Clear the per-Stage RAM pool                                   |
| Disk budget evicts a published segment                             | Index refresh removes its coverage                          | The next request without a published segment draws live        |

The timeline's grey coverage follows published segments. Cache admission happens
on normal exact draws; the benchmark also exercises repeated visits after an
explicit traversal and measures the first pass separately.

## Runs on the M2 Pro Mac mini

Use an isolated copy of the public `kiko-promo-film@1.0.0` project. Bake
`promo`, group `world`, seconds `[0,4]`, motion `off`, light theme, with
`scale` and `previewScale` both 0.25 and again both 1. The source
composition is 1920×1080 at 30 fps. Set PATH to include ffmpeg and ffprobe.
Run from the repository root with dependencies and Playwright browsers installed.

```sh
mkdir -p out
heavy node bench/preview-residency/run.mjs "$PROJECT"
heavy node bench/preview-residency/run.mjs "$PROJECT" --small
heavy node bench/preview-residency/run.mjs "$PROJECT" --full
heavy node bench/preview-residency/disk.mjs "$PROJECT"
heavy node bench/preview-residency/render.mjs "$PROJECT"
```

The Stage benchmark uses WebKit, five trials per mode, the same 480×270
viewport, and checks decoded canvas hashes after the seek sequences. It varies
the baked pixel dimensions independently of display size. The interval is the
time between animation callbacks while sending one scrub per callback. The
immediate count records a visible baked canvas on return from dispatch. A
published-index withdrawal and a scale change check stale-frame invalidation
with the cache enabled.

The disk probe encodes each exact displayed frame to lossless PNG once.
It writes the identical bytes to a temporary desktop directory over loopback
and to an OPFS directory in a persistent browser profile. It reopens a tab
before each of five cross-second passes and compares every decoded RGBA hash
to its source. Read timings include file access, PNG decode and drawing, ahead
of hash verification. These are warm filesystem microbenchmarks. They exclude
the Studio Web bridge, UI scheduling and power-loss durability. The harness
removes its temporary files and browser profile on completion.

The render probe uses the production Chromium `renderToCache` entry point,
one independent project per trial, seconds 4–5 at 480×270, one or two workers.
Cold time includes renderer startup and PNG cache publication. It then requests
the range again and records every decoded pixel hash. This measures production
frame generation independently of HEVC encoding or preview playback.

The raw trial files are written to `out/`. In [the numerical
results](results.json), triples are minimum, median and maximum across runs.

## Decision

Keep this branch experimental. The ROI depends on how many revisited frames
fit in the byte budget. At quarter resolution 32 MiB holds all 60 tested
frames. Reverse and cross-second revisits had a 15 ms P95 animation interval.
At full resolution it holds four frames. Cross-second P95 was 75 ms with the
pool and 74 ms with segments alone. Traversing the 60 frames to exact readiness
after a first pass cost 757 vs 591 ms at full resolution. The 8 MiB quarter-size
run retained 16 frames and immediately served all 56 revisits inside an
eight-frame working set, with just 16 of 60 immediate cross-second jumps.

Persistent per-frame PNGs took 3,173,501 bytes for the two seconds compared
with 134,791 bytes of HEVC. Reading one PNG back into a canvas on a fresh tab
had a 3 ms median run P95 on both stores. PNG pictures were lossless captures of
the decoded segments. The size ratio applies to this storage choice and source.
The experiment doesn't count this microbenchmark as a Studio OPFS latency win.

Separately, the production renderer captured the 30 distinct frames of second 4
in 1.43 s with one worker and 1.04 s with two (five paired runs). Every PNG
matched its serial reference when decoded. All ten repeats reused 30/30 frames.
This supports retaining frame-addressable computation while choosing the
persistent representation independently. The project doesn't exercise a
stateful Code layer in this measured window.
