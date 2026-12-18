# Sound effects: filters, EQ and dynamics inside a sound

## Sub-features

- `list_sound_effects`: every effect a sound may hold and each value it takes (id, label, type, minValue, maxValue, defaultValue, units, keys).
- `add_sound_effect <composition> <element> <effect>`: a `<HighPass>`, `<LowPass>`, `<Eq>`, `<Compressor>`, `<Gate>`, `<DeEsser>`, `<DeHum>` or `<Limiter>` inside an `<Audio>` or a `<Video>`, with `values`, `shape` (Eq) and `at` (its place among the others).
- Values changed and keyed with `set_param` on the effect's id; taken away with `delete_elements`.
- Heard the same in a render, the native preview and the browser preview.

## How to get to it (user POV)

A person asks the agent to clean up a voice ("cut the rumble, even it out, tame the s sounds"); the agent adds effects to the voice's `<Audio>` and the person listens in the Studio preview. The TSX shows them as nodes inside the sound.

## Driving it with verify-moga

```bash
node cli/moga.ts list-sound-effects --project $RUN/project
node cli/moga.ts add-sound-effect teaser music HighPass --values '{"frequency":120,"slope":24}' --project $RUN/project
node cli/moga.ts measure-loudness teaser --elements music --project $RUN/project
```

Proof: measure the sound alone (`measure_loudness elements`) before and after; `test/sound-effects.test.ts` runs the journey, keys included. The engine's own tests (`cargo test --lib effects:: mix::` in engine/) hold each effect's response and a window or seek to the whole mix.

## Gotchas

- Needs the engine built (`cargo build --release` in engine/): the ffmpeg fallback refuses a sound with effects.
- A value out of its range, or one the effect does not take, is refused when the composition is written.
- `DeHum` and `Limiter` values hold for the whole sound (no keys).
