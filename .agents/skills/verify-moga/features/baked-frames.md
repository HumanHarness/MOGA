# Baked frames: the preview's frames made ahead

## Sub-features

- `bake <composition> --width <css px> [--dpr 2] [--from --to --near] [--theme] [--lang] [--browser] [--max]`: bakes frames of the composition for a preview of that width and pixel ratio, in the browser build named (default MOGA's own Chromium), into `out/cache/bake/<key>.wcf` (WeftCut's frame format, zstd-1 bands). Answers `baked`, `already`, `never`, `ms`. Not over MCP (`STUDIO_ONLY`).
- The stage page asks `/api/bake?composition&width&dpr&browser[&theme][&lang]` for each frame's key and whether it is baked, and reads `/baked/<key>`; a baked frame shows as a picture over the stage, pixel for pixel the live paint (`runtime/baked.ts`).
- An edit re-keys only the frames it changes (`ops/frame-keys.ts`, nested compositions per frame): the rest stay baked.
- Studio: a second after the playhead last moved, with nothing playing, the preview bakes a dozen frames a call around the playhead, widening outward; the play bar's track marks baked stretches with a thin line (`playbar-band`).
- Never baked: frames where a video clip shows, films with no ground, any preview not in a Chromium build this computer can start (WebKit: Safari, the iPad, the macOS app).

## How to get to it (user POV)

Open a composition with a ground in the Studio (Chromium-based: the web Studio in Chrome, the Windows app) and leave the playhead still for a second: a line grows on the play bar's track around the playhead. Scrubbing or replaying over it shows those frames at once.

## Driving it with verify-moga

```bash
node cli/moga.ts bake moga-promo --width 960 --from 10 --to 13 --project $RUN/project
ls $RUN/project/out/cache/bake | wc -l      # 180 frames (60 fps × 3 s)
node scripts/bench-baked.ts                 # before/after: scrub, replay, open, heap, store (out/bench/baked.json)
```

Render tests: `test/baked.test.ts` (Chromium). Studio: `nsh test --target web test/baked-band.test.tsx` against `moga serve` on 8790 on a copy of `examples/sample`.

## Gotchas

- A baked frame is keyed by the preview's width, pixel ratio and browser build: resizing the preview, another Chrome version or another computer's Chrome is another view, baked again.
- The bake page stays open 30 s after a call; baking runs one call at a time.
- `examples/sample`'s `章节卡` (and any composition with a transparent ground) never bakes: the preview shows its panel through it.
