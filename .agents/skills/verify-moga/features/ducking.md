# Ducking: music lowered while someone speaks

## Sub-features

- `duck_music <composition> --voice <ids>`: where the voice speaks (its transcript's segments, or its level with `source: "level"` or no transcript), the music's volume gets a dip: `by` dB (−12), `attack` 0.15 s before speech, `hold` 0.3 s after, `release` 0.4 s back up; short pauses stay down.
- `music`: the sounds to duck (default every other `<Audio>`). The dip multiplies the volume the music had (keys or a still level).
- Again with other values starts from `duckedFrom` (the volume before), so the result is the same each time; `off` puts it back.
- Keys land on the music's own clock (inside a `<Group start>`, shifted by it). Music at another speed is refused.

## How to get to it (user POV)

A person asks the agent to "make the music duck under the voice-over". The music's volume line on the timeline shows the dips; the preview and every render hear them. They can drag any key.

## Driving it with verify-moga

```bash
node cli/moga.ts duck-music film --voice voice --project $RUN/project
grep -n 'duckedFrom\|volume' $RUN/project/compositions/film.tsx
node cli/moga.ts duck-music film --voice voice --by -6 --project $RUN/project   # starts again from duckedFrom
node cli/moga.ts duck-music film --off --project $RUN/project
```

The project needs a voice with pauses and a music bed (ffmpeg `aevalsrc` tones as in `test/duck.test.ts`, or real files). Proof: the music's volume is its old level × 10^(by/20) during speech and back between stretches more than a fall and rise apart; `off` restores the original attribute exactly.

## Gotchas

- With no transcript and `source` unset, speech is found from level: a voice track with loud room noise may duck through its pauses. Transcribe it first for clean edges.
- A volume with eased keys (other than linear) is refused: the dip is laid over straight segments.
- A sound placed more than once (a component used twice) is refused: its placements share one volume.
