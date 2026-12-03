# Eases between keyframes: speed curves, volume curves, code params

Every stretch between two keyframes moves on its own ease (`GLOSSARY.md`: Ease, Speed curve), whatever the prop: an element's place or size, an audio element's volume (its Volume curve), a code element's params.

## Sub-features

- `edit_elements` keyframes: a stop's `ease` is a spring token, a named curve, `"linear"`, or a speed curve `[x1, y1, x2, y2]` (stored as `{ bezier }`, spanning the time from the stop before).
- An audio element's `volume` takes keyframes; the mix (Studio preview, browser export, ffmpeg render) follows the curve. Its other props refuse keyframes.
- A code element's `param:<name>` props are keyframed like any prop; the page reads them at each time as `MOGA_CODE.params` and `seek(t, params)`. `add_code`'s `params` declares each (type number, color, boolean, text or choice; label, min, max, step, unit, options, default): defaults become `param:` props, and the Studio's tune panel names, ranges and offers choices from it (`test/ops.test.ts`, `studio/test/compare-settings.test.tsx`). `MOGA_CODE.bezier(u, [x1, y1, x2, y2])` is the same speed curve for moves inside the code.
- Feedback and history: a keyframe on a speed curve shows it drawn, with two handles to drag, its four numbers and four curves to start from (linear, ease in, ease out, ease in-out); keeping it keeps the person's curve.

## How to get to it (user POV)

Ask the agent for a move "slow at the end", a music duck under the voice-over, or a 3D camera that eases in. In 反馈与历史, open the agent's change and the element: each keyframe on a speed curve has a 速度曲线 row to drag.

## Driving it with verify-moga

```
node cli/moga.ts edit-elements --project <p> --input '{"composition":"t","elements":[{"element":"bed","keyframes":{"volume":[{"t":1,"v":1},{"t":2,"v":0.1,"ease":[0.42,0,0.58,1]}]}}]}'
node cli/moga.ts render --project <p> --input '{"composition":"t"}'   # then ffmpeg astats on out/t.mp4 at a few times
node cli/moga.ts still --project <p> --input '{"composition":"t","t":[0,1.5,3]}'  # a code element drawing its params
node --test --test-name-pattern "curve|sound's volume" test/ops.test.ts
cd studio && nsh test --target web test/curve-shots.test.tsx   # seeded demo plus an agent change keyframing the end logo on a speed curve
```

## Gotchas

- A volume curve is sampled at 60 points a second where it bends and joined by straight lines in every mixer; a spring that rings faster than that is smoothed.
- In clock mode a code element's page steps frame by frame to a time, and sees the params of the time asked for at every step.
