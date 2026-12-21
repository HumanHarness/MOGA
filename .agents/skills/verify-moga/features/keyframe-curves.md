# Eases between keyframes: speed curves, volume curves, code params

Every stretch between two keyframes moves on its own ease (`GLOSSARY.md`: Ease, Speed curve), whatever the prop: an element's place or size, an audio element's volume (its Volume curve), a code element's params.

## First keyframe in TSX

Open the properties of a Text element with no written opacity. On an open timeline layer or a picked clip, expand all values. In each view, add an opacity keyframe at the playhead, remove it with the same button, then undo. Check that the diamond stays available, the value stays at 1, and the keyframe returns at the original frame. A formula, a fixed field and a sound's pitch have no diamond. Replay the same operations with `SEED=2312 STEPS=60 node scripts/tests.ts fast test/key-toggle-monkey.test.ts` and check the button states with `node formal/key-toggle/check.mjs`.

## Sub-features

- In a TSX composition, read `timeline_rows` and check each layer's count of keyed values and distinct frames per value. Use `delete_keyframes` with that version. A selection at 1.01 s at 30 fps removes frame 30. Clearing a list keeps its sole value or its explicit local zero value. A missing rest, a locked ancestor, a changed selection or a formula refuses the whole batch. Check the counts again, undo and redo. Run `node --test test/tsx-delete-keys.test.ts`, `node formal/keys/check-delete.mjs` and `SEED=2282 STEPS=8 node --test test/tsx-ops-monkey.test.ts`.

- `edit_elements` keyframes: a stop's `ease` is a spring token, a named curve, `"linear"`, or a speed curve `[x1, y1, x2, y2]` (stored as `{ bezier }`, spanning the time from the stop before).
- An audio element's `volume` takes keyframes; the mix (Studio preview, browser export, ffmpeg render) follows the curve. Its other props refuse keyframes.
- A code element's `param:<name>` props are keyframed like any prop; the page reads them at each time as `MOGA_CODE.params` and `seek(t, params)`. `add_code`'s `params` declares each (type number, color, boolean, text or choice; label, min, max, step, unit, options, default): defaults become `param:` props (`test/ops.test.ts`). `MOGA_CODE.bezier(u, [x1, y1, x2, y2])` is the same speed curve for moves inside the code.
- `set_param` with `t` and `split: true` adds a keyframe at `t` holding the value already there, the motion unchanged: a speed curve or linear stretch is cut exactly in two (`splitBezier`, `splitStop` in `core/params.ts`), a spring or named curve passes its ease to the new stop.
- Studio, an element's tab with one value's chip pressed: on the play bar's keyframe row a press on a diamond picks it out (the playhead goes there), a second press opens its value, which follows the hand on the stage (slider, field, colour picker; once a display frame, nothing written) and is written once as it closes (✓, a press outside or Escape; no history entry when unchanged), with icon buttons reset · delete · done; held and dragged past 4 px it moves on whole frames, never past its neighbours (`keyDrag`), the stage showing its value where it is held; where the playhead is on no keyframe a hollow diamond adds one (`split`); the delete key takes the picked-out keyframe away (`studio/features/key-edit.ts`, `key-popover.tsx`).

- **Smooth Fit:** on an explicitly keyframed continuous number (including video X/Y, camera zoom and audio volume) open that value's curve. Select a span or use the whole run, then **Smooth**; the dashed candidate shows the retained points and the largest frame-by-frame deviation. Apply writes one change to that track only. Cuts, discrete controls and colours are not fitted. Preset/inherited motion and a pointer path are separate from the element's editable track. From CLI/MCP call `set_param { name, fit: { from?, to?, count? | tolerance? } }`; an unattainable tolerance does not write anything.

- Dense keyframes (a camera path baked to one every frame, thousands per value): the keyframe row and the curve area draw only the window the bar shows, each moment by the room it has (a diamond from 12 px apart, a tick from 3, a band with the followed value's line under that), from keyframes compiled once (`core/sampler.ts`); a press takes the nearest moment, never its neighbour. Only diamonds get a view (`playbar-key-<frame>`, `curve-point-<i>`); the row's and the plot's accessibility value says how many keyframes they hold (`studio/test/dense-keys.test.tsx`, F9 in `params-entry.tsx`).

- Layer shortcuts (#2309) preserve the layer and node keyframes through `split_element` and `paste_elements`.
  A cut uses `delete_elements { cut: true }` and keeps the returned `fromVersion` for paste.

## How to get to it (user POV)

Select a layer on the timeline, move the playhead inside it and press Ctrl/⌘+Shift+D. The second part starts on the
row above. Undo, copy or cut the layer with Ctrl/⌘+C or X and paste with Ctrl/⌘+V. Undo each change separately.
Backspace and Delete remove the selection. While typing, both keys edit the text.

Ask the agent for a move "slow at the end", a music duck under the voice-over, or a 3D camera that eases in. The Studio shows the result before and after in History. In an element’s tab you can edit its values, including an already-keyed numeric track: pick a value's chip, then press, drag or add keyframes on the keyframe row over the play bar.

## Driving it with verify-moga

```
node cli/moga.ts edit-elements --project <p> --input '{"composition":"t","elements":[{"element":"bed","keyframes":{"volume":[{"t":1,"v":1},{"t":2,"v":0.1,"ease":[0.42,0,0.58,1]}]}}]}'
node cli/moga.ts render --project <p> --input '{"composition":"t"}'   # then ffmpeg astats on out/t.mp4 at a few times
node cli/moga.ts still --project <p> --input '{"composition":"t","t":[0,1.5,3]}'  # a code element drawing its params
node --test --test-name-pattern "curve|sound's volume" test/ops.test.ts
node formal/layer-edits/check.mjs
SEED=2309 STEPS=100 node --import ./test/home.ts --test test/layer-edits-monkey.test.ts
node --import ./test/home.ts --test test/{key-presets,timeline-split,timeline-paste,tsx-time,tsx-paste,track-clip-keys}.test.ts
cd studio && nsh test --target web test/layer-edits.test.tsx   # serve a copy with engine/fixture/source/layers.tsx as compositions/layers.tsx
node --test test/fit-keys.test.ts test/params.test.ts test/param-looks.test.ts test/value-tune.test.ts test/sampler.test.ts   # split exactness, drag clamp, live tune, the row's plan, the compiled keyframes
cd studio && nsh test --target web test/key-smooth.test.tsx   # serve a copied project with media/talk.mp4
cd studio && nsh test --target web test/key-edit.test.tsx   # against a moga serve on 8790
```

Run `studio/test/curve.test.tsx` on the Web target against a throwaway project with a signed-out test home. Apply a curve, save it both to the project and to personal presets, then delete the personal copy and check the project token. `studio/test/curve-presets-window.test.tsx` covers late replies and switching project windows. `test/curve-presets.test.ts` uses separate homes and a local Hub for account sync.

## Gotchas

- A volume curve is sampled at 60 points a second where it bends and joined by straight lines in every mixer; a spring that rings faster than that is smoothed.
- In clock mode a code element's page steps frame by frame to a time, and sees the params of the time asked for at every step.

## Live code parameter commits

`node scripts/tests.ts render test/stage-load.test.ts` drives the preview's real stage protocol and the `set_param` HTTP operation. A live tune and its persisted keyframe should keep the same code iframe, and the tuned and saved pixels should match. Structural changes must release the old code listener; a slower stage load cannot take the view after a newer load is received. Check the content ownership model with `pnpm verify:stage`.
