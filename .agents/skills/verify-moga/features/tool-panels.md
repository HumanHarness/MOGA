# Inline controls and native tool panels

## Sub-features

- Independent composition and layer controls, with optional baking to node keys.

- A native pad in the properties of a TSX composition or a replaceable project tool.
- A numeric value shown as a slider that keeps its keyframe button.
- Recording on the playback clock with a single undo for all mapped channels.

## How to get to it (user POV)

Open [inline.tsx](../../../../examples/camera-pad/inline.tsx) as a composition.
In the rows under the preview tabs open rig, press Record, drag diagonally while the picture moves,
stop, replay and apply. Close rig and open badge for its recording slider. Open ring to see the w slider and its keyframe button.
Try Cancel and Undo. See the [examples](../../../../docs/decisions/tool-panels.md#inline).

Open [controls.tsx](../../../../examples/camera-pad/controls.tsx). Drag Wind and key it.
The ring widens as the bar gets shorter. Select badge and record a change to Size.
Only the height of the ring follows Size. Return to the composition and choose Bake.
Check the two destinations, cancel, then confirm. Undo restores both expressions.

## Driving it with verify-moga

Copy controls.tsx into compositions. Call `control_bake_target` with
`{"path":"compositions/controls.tsx","element":"wind","control":0}`.
Expect one key from 120 identical samples for each of badge/ring.w and
meter/bar.h. Preview again with `perFrame: true` to see 120 keys each. The two
tokens differ. Confirm the original preview with its original inputs plus
`before` using `bake_control`. Size still drives ring.h and Wind keeps its input.
Undo once. Change the formula and confirm that the old token fails.

Run `node scripts/tests.ts fast test/tool-bindings.test.ts`. In the delayed
jump, height changes on the composition clock and the letter starts at 0.5 s.
Use `tolerances: { y: 0.25, scaleY: 0.002 }` in both calls. Check the preview
against the printed keys, the landing and the worst error across all 60 active
frames. Change the options or edit a key between calls and expect a refusal.
Undo restores the live expressions. The threshold case checks that a sudden
change stays a step even when fitting is enabled.

Open [jump.tsx](../../../../examples/camera-pad/jump.tsx). Open J's properties and press
the bake button on 位置 Y. Choose 自动简化 (y 0.25), preview: 60 frames, 3 keys, frames
15–74. Switch to 逐帧保留 and the preview is gone; preview again for 60 keys, cancel,
then apply the 3-key fit. 缩放 Y still reads Jump height. From the composition's
Jump height, 烘焙关联属性… lists only J.scaleY now. Undo twice restores both
expressions. Over CLI or HTTP call `expression_bake_target` with
`{"path":"compositions/jump.tsx","element":"J","attr":"y","tolerance":0.25}`, then
`bake_expression` with the same input and `before`. Neither is in the MCP catalog.
`node scripts/test-bake-expression.ts` drives this in the web Studio (light, dark,
1000 px) and writes pictures under out/studio-nsh.

Launch an isolated project. Put the example under compositions/inline.tsx.
Call CLI `tool-gesture-target` with path compositions/inline.tsx, element rig and inline true.
Use its path, element, revision and before in HTTP `apply_tool_gesture` with recorded true and
points `[{"ms":0,"x":0.5,"y":0.5},{"ms":4000,"x":0.6,"y":0.8}]`. Read the file with
MCP `read_tsx` and check x, z and focusDistance have keys. Undo once.
Run `node scripts/test-tool-panel.ts` from the root with engine/pkg built, ffmpeg and NSH.
Inspect the recording, take and slider screenshots under out/studio-nsh.

## Gotchas

A test drag proves pointer capture. Try two real fingers and a held key separately.
An empty recording must leave the file alone. Applying replaces curves from the shot start.

## Numeric controls and Code layers

Copy parameters.tsx and pulse.tsx from examples/camera-pad into the disposable
compositions directory together. Open parameters. Record a diagonal drag on the
first control and apply. Check the circle and both dots change in the preview.
Pick meter/bar, move the slider and press the diamond. Check w and opacity were
keyed together, then undo twice. The native test above covers this journey too.
For CLI, HTTP and MCP repeat the inline round trip with element pulse, control 0,
and check spread and radius on the instance. Changing the imported source is
unnecessary. Run test/tool-bindings.test.ts for timing, duplicate ids and Html
parameters. The Html test checks the engine's values independently of page drawing.

For cross-element mappings, copy linked.tsx and pulse.tsx together. The native
test uses this example for its final recording and diamond. In Pulse + meter,
record a drag up and right through x=0.68 then back to centre. The ring grows,
the dots move apart, the bar shortens and the lamp switches on then off without
fading. Apply and verify four tracks. Choose Balance, move the slider and key
opacity on both the bar and pulse. Undo once for both opacity keys and again
for the take. Compare the restored composition byte for byte. For the operation
round trip, use inline element pulse with control 0, start at (0.5,0.5) and
finish at (0.85,0.25). Check pulse radius and spread, meter/bar w and lamp
opacity, including hold keys on the lamp.

For input sources, copy inputs.tsx and pulse.tsx and supply a changing
media/beat.wav. Pick Music + beat. Preview and stop, then key the position.
Record, wait through several beats, stop and apply. Check radius, spread, bar
width and the lamp's hold keys. Undo twice to restore the source. The native
test generates a changing tone and checks both edits. On macOS with a MIDI
input, select MIDI · CC 74, press + MIDI and move CC 74 on channel 1. The
opacities move in opposite directions. Record and apply, then undo. Changing
channel or CC should leave the values alone. For headless verification use
tool_gesture_target inline and sample true, control 0 with element pulse for
music or control 1 with meter/bar and MIDI events. Pass the returned points
to apply_tool_gesture with recorded true. Read through MCP and undo once.

For the control console, open console.tsx with the same pulse.tsx and
media/beat.wav. Check that meter is visible above the console. Open Properties from the rail. Check the hierarchy stays under the tabs.
Select meter and bar, check the matching attributes, then press the composition tab to restore the console. Open the source from the preview header. Confirm the graph opens independently from the rail. Check the track selector, two automatic levels and the Balance slider. Record all tracks. Drag Motion, scroll vertically and hold
A or D. Stop and replay before applying. Check for six independent tracks.
Choose pulse/radius and record another drag. Check the replacement count before Apply. Compare the TSX excluding
radius with the first recording. Close Properties and check that only the selected track is armed. Undo once for that first recording, again
for the untouched file. The native test covers the mouse drag, automation,
replay, both writes and undo. For headless verification use
tool_console_target with sample true and apply_tool_console, first with
all tracks and then with track pulse/radius. Try the old before value and a
mismatched end time. Both should leave the file untouched. Run
test/tool-console.test.ts for filtered MIDI events on two channels.
