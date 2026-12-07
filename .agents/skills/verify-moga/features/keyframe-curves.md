# Eases between keyframes: speed curves, volume curves, code params

Every stretch between two keyframes moves on its own ease (`GLOSSARY.md`: Ease, Speed curve), whatever the prop: an element's place or size, an audio element's volume (its Volume curve), a code element's params.

## Sub-features

- `edit_elements` keyframes: a stop's `ease` is a spring token, a named curve, `"linear"`, or a speed curve `[x1, y1, x2, y2]` (stored as `{ bezier }`, spanning the time from the stop before).
- An audio element's `volume` takes keyframes; the mix (Studio preview, browser export, ffmpeg render) follows the curve. Its other props refuse keyframes.
- A code element's `param:<name>` props are keyframed like any prop; the page reads them at each time as `MOGA_CODE.params` and `seek(t, params)`. `add_code`'s `params` declares each (type number, color, boolean, text or choice; label, min, max, step, unit, options, default): defaults become `param:` props (`test/ops.test.ts`). `MOGA_CODE.bezier(u, [x1, y1, x2, y2])` is the same speed curve for moves inside the code.
- `element_params` lists the values of every kind of element, in groups (`core/param-catalog.ts`): where it sits (`transform`), how it shows (`look`, the clip box's five props one `compound: "clip"` control), its type's own (text, shape, image, video, composition, html, adjustment), a code element's params (`code`), a component's props (`component`); a sound only `volume`; a camera (`"@camera"`, `"<group>@camera"`, at rest when it has none yet) x, y, zoom, z, roll, lens, focus (kind `focus`: a depth or `"@<element>"`), aperture; a composition of elements none. Each says `keyable` (text, font, align, src, fit and other values that change at once are set where they rest), `common` (shown unfolded), `labelKey` (a Studio word, `studio/locales/call.yml` and `params.yml`), and `presets` when a motion preset moves it (its stops are the element's own keyframes only). `set_param` sets, keys and splits any of them (`test/element-values.test.ts`, against `examples/sample`'s moga-promo).
- `set_param` with `t` and `split: true` adds a keyframe at `t` holding the value already there, the motion unchanged: a speed curve or linear stretch is cut exactly in two (`splitBezier`, `splitStop` in `core/params.ts`), a spring or named curve passes its ease to the new stop.
- Studio, an element's tab with one value's chip pressed: on the play bar's keyframe row a press on a diamond picks it out (the playhead goes there), a second press opens its value, which follows the hand on the stage (slider, field, colour picker; once a display frame, nothing written) and is written once as it closes (✓, a press outside or Escape; no history entry when unchanged), with icon buttons reset · delete · done; held and dragged past 4 px it moves on whole frames, never past its neighbours (`keyDrag`), the stage showing its value where it is held; where the playhead is on no keyframe a hollow diamond adds one (`split`); the delete key takes the picked-out keyframe away (`studio/features/key-edit.ts`, `key-popover.tsx`).

## How to get to it (user POV)

Ask the agent for a move "slow at the end", a music duck under the voice-over, or a 3D camera that eases in. The Studio shows the result before and after in History; it has no control to drag a curve (the agent or the CLI sets it). A code element's or component's values are edited in its tab: pick a value's chip, then press, drag or add keyframes on the keyframe row over the play bar.

## Driving it with verify-moga

```
node cli/moga.ts edit-elements --project <p> --input '{"composition":"t","elements":[{"element":"bed","keyframes":{"volume":[{"t":1,"v":1},{"t":2,"v":0.1,"ease":[0.42,0,0.58,1]}]}}]}'
node cli/moga.ts render --project <p> --input '{"composition":"t"}'   # then ffmpeg astats on out/t.mp4 at a few times
node cli/moga.ts still --project <p> --input '{"composition":"t","t":[0,1.5,3]}'  # a code element drawing its params
node --test --test-name-pattern "curve|sound's volume" test/ops.test.ts
node --test test/params.test.ts test/param-looks.test.ts test/value-tune.test.ts   # split exactness, drag clamp, live tune
node --test test/element-values.test.ts   # every type's values, the camera's focus, the sample's real stops
node cli/moga.ts element-params --project <a copy of examples/sample> --input '{"composition":"moga-promo","element":"@camera"}'
cd studio && nsh test --target web test/key-edit.test.tsx   # against a moga serve on 8790
```

## Gotchas

- A volume curve is sampled at 60 points a second where it bends and joined by straight lines in every mixer; a spring that rings faster than that is smoothed.
- In clock mode a code element's page steps frame by frame to a time, and sees the params of the time asked for at every step.
