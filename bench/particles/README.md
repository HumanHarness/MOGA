# 100,000 fading particles

Four films for the particle frame cost on a real GPU (#2415, on top of #2066). Each emits 100,000 particles a second
for one second each and fades them out over their life; they differ only in what each particle is.

| Film            | Each particle                         | Layer per particle                      |
| --------------- | ------------------------------------- | --------------------------------------- |
| `fade-one.tsx`  | one rectangle                         | no (#2066 draws it at its opacity)      |
| `fade-two.tsx`  | a group of a rectangle and an ellipse | yes: two shapes overlap inside the fade |
| `fade-text.tsx` | one glyph of text                     | yes                                     |
| `fade-blur.tsx` | one rectangle with `motionBlur={180}` | yes                                     |

Time one frame once the emitter is full (frame 45) with its passes:

```sh
moga-gpu --source bench/particles/fade-one.tsx --from 45 --to 45 --observe --json --out out/fade-one
```
