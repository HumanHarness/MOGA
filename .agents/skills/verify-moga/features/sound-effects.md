# Sound effects: filters, EQ and dynamics inside a sound

## Sub-features

- `list_sound_effects`: every effect a sound may hold and each value it takes (id, label, type, minValue, maxValue, defaultValue, units, keys).
- `add_sound_effect <composition> <element> <effect>`: a `<Denoise>`, `<HighPass>`, `<LowPass>`, `<Eq>`, `<Compressor>`, `<Gate>`, `<DeEsser>`, `<DeHum>`, `<Limiter>`, `<Reverb>`, `<PitchShift>`, `<RingModulator>`, `<Echo>` or `<Distortion>` inside an `<Audio>` or a `<Video>`, with `values`, `choice` (an Eq's shape, a Denoise's model) and `at` (its place among the others; a Denoise always goes first).
- `<Denoise model="deepFilterNet3"|"rnnoise" reduce={dB}>`: the noise taken out of the whole file once and kept beside its conformed sound (`out/footage/<file>.pcm/denoise-<model>-<reduce>.f32`); DeepFilterNet3's files (8 MB) are fetched into `<home>/denoise/` the first time.
- `add_voice_preset <composition> <element> <preset>`: a voice by name (chipmunk, giant, robot, telephone, megaphone, hall) put on in one edit, its effects after the ones the sound holds (core/voice-presets.ts).
- In the Studio: a TSX clip's right-click menu (timeline and tab column) has 变声 (the presets) and 添加音效 (any effect); the clip's rows in the tab column hold each effect, opened on all its values with sliders and keyframe buttons; an effect's own menu removes it.
- Values changed and keyed with `set_param` on the effect's id; taken away with `delete_elements`.
- Heard the same in a render, the native preview and the browser preview.

## How to get to it (user POV)

A person asks the agent to clean up a voice ("cut the rumble, even it out, tame the s sounds"); the agent adds effects to the voice's `<Audio>` and the person listens in the Studio preview. The TSX shows them as nodes inside the sound. Or the person right-clicks the clip, picks 变声 → 机器人, unfolds the clip in the tab column and drags the effect's sliders or keys them.

## Driving it with verify-moga

```bash
node cli/moga.ts list-sound-effects --project $RUN/project
node cli/moga.ts add-sound-effect teaser music HighPass --values '{"frequency":120,"slope":24}' --project $RUN/project
node cli/moga.ts add-sound-effect teaser music Denoise --choice rnnoise --project $RUN/project
node cli/moga.ts add-voice-preset teaser music robot --project $RUN/project
node cli/moga.ts measure-loudness teaser --elements music --project $RUN/project
```

In the Studio: `studio/test/clip-voice.test.tsx` (against a serve whose compositions/voice.tsx holds one `<Audio id="talk">`) opens the menu, changes the voice, unfolds the effect and undoes it, in light and dark.

Proof: measure the sound alone (`measure_loudness elements`) before and after; `test/sound-effects.test.ts` runs the journey, keys included. The engine's own tests (`cargo test --lib effects:: mix::` in engine/) hold each effect's response and a window or seek to the whole mix.

## Gotchas

- Needs the engine built (`cargo build --release` in engine/): the ffmpeg fallback refuses a sound with effects.
- A value out of its range, or one the effect does not take, is refused when the composition is written.
- `DeHum` and `Limiter` values hold for the whole sound (no keys), as do `Denoise` and a `Reverb`'s pre-delay.
- `Denoise` needs `moga-denoise` built (`cargo build --release -p moga-denoise` in engine/). The first use of `deepFilterNet3` fetches its model; use `rnnoise` to drive it offline. The browser tab has no server to run the model: it plays such a sound as recorded.
- A `Reverb`'s tail stops where the sound ends (put silence after it, or let the sound run on).
