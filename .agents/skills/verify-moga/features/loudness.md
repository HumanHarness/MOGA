# Loudness: measure a mix and bring it to a target

## Sub-features

- `measure_loudness <composition>`: integrated (LUFS), loudness range (LU), true peak (dBTP), max momentary and short-term, through the composition's master; `raw` measures the mix without it. Reports `drift` and a note when the mix moved more than 1 LU from the loudness written.
- `normalize_loudness <composition>`: a preset (streaming −14/−1, apple −16/−1, podcast −16/−1, broadcast −23/−1, atsc −24/−2) or `loudness`/`truePeak`; writes `loudnessGain`, `truePeak` and the `loudness` reached on `<Composition>`. Gain capped at `max_gain` (+20 dB). `off` removes them.
- `elements` on either: each named sound alone (by its volume, keys scaled), for matching dialogue clips; the master is untouched.
- The export dialog says when a normalized composition has drifted more than 1 LU (声音改过了…再按一次).
- The master is heard in the native preview, the browser preview (approximated limiter) and every export; `render` answers with `sound` (the exported mix's loudness, and a warning above 0 dBTP).

## How to get to it (user POV)

Studio: 导出 → 响度 → pick a preset → 标准化. The line under it shows the loudness reached, the true peak and the gain; the preview plays it at once. An agent calls the same operations.

## Driving it with verify-moga

```bash
node cli/moga.ts measure-loudness teaser --project $RUN/project
node cli/moga.ts normalize-loudness teaser --preset streaming --project $RUN/project
grep -n 'loudness' $RUN/project/compositions/teaser.tsx
node cli/moga.ts measure-loudness teaser --project $RUN/project   # on target, no drift
```

The project needs a sound: `add_sound` a file (e.g. pink noise from `ffmpeg -f lavfi -i anoisesrc=color=pink:amplitude=0.3`). Proof: the second measure is within 0.5 LU of the target with the true peak at or under the ceiling; `test/loudness.test.ts` runs the whole journey, render included.

## Gotchas

- A very quiet mix hits the +20 dB cap and lands under the target; the composition records what it reached, so it does not read as drift.
- The engine must be built (`engine/target/release/moga-gpu`); without it the mix falls back to ffmpeg (`volume` + `alimiter`), which is close but not the same limiter.
- A silent composition is refused.
