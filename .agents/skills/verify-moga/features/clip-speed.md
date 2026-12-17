# Clip speed: faster, slower, ramped, held (freeze frames)

## Sub-features

- `speed` on a `<Video>` (0 to 100): the source time is the speed integrated over time (`Node::own_time`), so keyframes on `speed` ease from one speed to the next and a stretch at 0 holds a frame. `time` (keyed) shows a source second directly, as a time remap. A `<Group>`'s `speed` is integrated the same way ([decision](../../../../docs/decisions/media.md#speed)).
- `set_speed { composition, element, speed, keep }`: a constant speed. `keep: "source"` (default) shows the same stretch of the file, so the clip's time group ends sooner or later and its keyframes are drawn together or apart; `keep: "duration"` keeps its length. A keyed speed or a remapped time is refused with why.
- Timeline edits (head trim, cut) move `offset` on by the source seconds played at the clip's speed; a clip with a keyed speed keeps a start before its group's instead.
- Studio: a picked video's values show `speed` (1 where the file writes none), a number field with 0.5×, 1×, 2×, 3×, 4× and 5× chips under it (`tsx-value-<id>-speed-field`, `tsx-value-<id>-speed-speed-2`). Both write set_speed (keep source); a speed with keyframes is edited as any keyed number, with its diamond.
- `freeze_frame { composition, element, at, duration = 2 }`: the frame at `at` held; the clip is cut there, a clip of the same file at speed 0 comes in, the rest comes on later. At the clip's first frame the whole clip comes later; at its end its last frame is held after it. Refused for a keyed speed or a remapped time.
- Timeline: right-click a video clip with the playhead over it, 定格当前帧 (`menu-clip-freeze-<row id>`). A clip at speed 0, and a clip's stretch past the end of its file, are hatched and marked 定格 (`timeline-hold-<row id>`).
- Sound: a video's own sound and an `<Audio>` at another speed play along a time map (`Sound.map`), pitch kept (`pitch="keep"`, the default) or moved (`pitch="shift"`); silent where held (speed 0). The Studio's values show `pitch` once the speed is not 1.
- Not yet: in the preview, a keyed speed or a remapped time is silent (an export hears it); the browser tab plays no sound at another speed.

## How to get to it (user POV)

Pick a clip on the timeline, open its values in the preview's tab column, press 2× (or type a speed). The clip on the timeline gets shorter and plays twice as fast. Press the diamond by speed to key it, move the playhead and set another speed for a ramp.

## Driving it with verify-moga

```bash
node cli/moga.ts set_speed film clip 2 --project $RUN/project          # its window, now half as long
node cli/moga.ts set_speed film clip 0.5 --keep duration --project $RUN/project
node cli/moga.ts edit_elements film --project $RUN/project ...          # keyframes on speed for a ramp
node cli/moga.ts still film --t 1.5 --project $RUN/project              # the frame the integral picks
node cli/moga.ts freeze_frame film clip 60f --project $RUN/project      # hold the frame at 2 s for 2 s
```

Unit and operation checks: `node --test test/tsx-speed.test.ts test/tsx-freeze.test.ts`; the engine's `cargo test --manifest-path engine/format/Cargo.toml keyed_speed integral`.

## Gotchas

- A speed written as an expression is read as it is now over the whole clip (no integral).
- Sound: a sound in a group at another speed is still not heard (`unheard` in the engine's track).
