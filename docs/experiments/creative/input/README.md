# Perform a gesture and revise one stretch

The question for [#1270](https://github.com/humanharness/moga/issues/1270) is whether someone can keep the timing of a performance, revise just one stretch and direct several elements from it.

Open `index.html` locally beside `model.js`. No installation, network access or device permission is needed. Everything lives in memory until reload. Run `node check.mjs` for the model checks.

## Try it

1. Press **回放**. Watch the example pause with the pointer held, release, then start again. Horizontal motion rotates the flower and positions the peak. Vertical motion sizes the flower and sets the height of the bars. Pressing lights the flower centre and the nearest bar.
2. Leave the range at 1–3 seconds. Press **录制选段** and drag on the dark pad. Stop moving, release, then press somewhere else before the countdown ends. The first press starts the clock. **取消录制** discards an unfinished attempt.
3. Compare **示例** with **录制 1** at the same time using the version menu. Expand the input records for the individual take. The shorter take wins only inside its selected range. Select the latest version to record again. **撤销重录** removes the newest take. **全段** selects all four seconds.
4. Change **共同幅度** to adjust both elements. **仅花瓣数** changes the flower alone. Scrub back and forth at 24, 30 and 60 fps. Compare common times such as 1.5 seconds.

## What is retained

Each take keeps the delivered pointer events in order, with fractional milliseconds relative to the first press plus the selected start, coordinates normalized and bounded to the pad, and down, move or up. The pad accepts one pointer at a time. Browser event coalescing may reduce detail. These are the inputs before any conversion to frames. The example is synthetic.

The newest take covering a time wins. Ranges include their start and exclude their end, except that the end preview at four seconds belongs to the take reaching it. No blending occurs at the boundaries. A jump there is possible. The original events remain intact, even inside an overlapping take. Holding through the end leaves the press active until the boundary.

Continuous values move linearly between events while pressed. After a gap longer than 100 ms, the previous position holds until the final 100 ms. This heuristic preserves rests but may make sparse input move too abruptly. Release holds the position until a new press. Press state changes at the event time, and the last event wins ties. Very short presses can fall between frames and still appear in the records. Playback computes each time from the frame number and rate. A display refresh only chooses which frame to show. The graph samples every 5 ms for display.

## Possible handoff

Follow the proposed **Null** and **Control** design in [Camera layers §6a](https://github.com/humanharness/moga/blob/feature/wgpu/docs/decisions/camera.md#6a-controls-a-null-as-a-control-panel). Keep the original takes separately. Derive point and boolean values for the Null, with a shared numeric amplitude. Elements could read those Controls by stable id through `prop`. Petal count stays on the flower. This experiment defines no MOGA syntax, operation or persistence format.

For future inputs, explicitly ask the person to select and approve each source, the values to record and when capture starts. Show the active source and a stop action. Keep replay independent of the device. For a pen, opt into pressure and tilt. For MIDI, select a port and specific notes or controls. For OSC, approve a sender and addresses before listening. For data, choose a file, time column and fields. For sensors, request only the selected readings with device permission. Preserve timing, units and discrete events, then map values to Controls separately. None of these connections are implemented here.
