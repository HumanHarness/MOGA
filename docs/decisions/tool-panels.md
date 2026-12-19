# Tool panels

## 1. The host owns input and edits

<a id="host"></a>
_Proposed in #1407 and #1408, part of #1405._

Someone who wants to move a layer by hand can ask an agent to make a tool panel.
The agent calls `put_tool_panel` with this string as `toolSource` and keeps the source for revisions.

```tsx
function panel() {
  const title: string = 'Orbit';
  return <GesturePad version={1} title={title} mapping="position" />;
}
```

Open the panel in the Studio, select one top-level `Layer` in a TSX composition and drag.
Hold Shift to keep a direction from the centre. Release Shift to steer again.
The stage previews the current point. Cancel drops the take.
Apply replaces both curves from the start of the layer in one edit. Undo restores both.
The position pad spans the composition from top left to bottom right.
Change the mapping to `turn` and call `put_tool_panel` again for rotation (−180 to 180 degrees)
and scale (2 at the top to 0.25 at the bottom).

A tool runs once when put. esbuild strips TypeScript and lowers JSX. A fresh QuickJS context
receives no bridge to files, processes, network, project data, NSH or operations. It has a
64 KiB source limit, an 8 MiB heap budget, a 256 KiB stack budget and a 200 ms interrupt budget
during evaluation. These limits cover the guest. The compiler and the WebAssembly runtime
run in the host process. The descriptor is untrusted even after evaluation.

For now one project has one panel. The host accepts only a version, title and validated mapping,
checks them again on read and renders its own NSH control. The project stores only this data
and an installation id in `tool-panel.json`. Opening a project never evaluates tool source.
A failed put leaves the previous panel in place. A fresh revision invalidates pending input.
There is no general grant mechanism yet. Adding callbacks or arbitrary operations would change
this boundary and needs a separate decision.

### Using the same edit from an agent

1. Read `tool_panel` to see the current mapping. Use `tool_gesture_target` with
   `{"path":"compositions/layers.tsx","element":"badge"}` for the layer in the test fixture.
2. Pass its `path`, `element`, `revision` and `before` unchanged to `apply_tool_gesture`.
   Add `points`, for example `[{"ms":0,"x":0.2,"y":0.5},{"ms":600,"x":0.8,"y":0.3}]`.
   An ordinary gesture has 2–1024 points with coordinates in [0, 1]. Integer milliseconds start at zero,
   increase strictly and end by 3000. The host checks the project, revision, file, layer,
   format, timing and mapped attributes before writing. A stale take needs a new read.
3. Call `remove_tool_panel` with its current `revision` to remove the tool. Playback and
   export read ordinary TSX keyframes. They need neither the panel nor QuickJS.

Run `node --test test/tool-panel.test.ts test/camera-pad.test.ts` with the engine built for WebAssembly.
It checks isolation, invalid replacements, stale takes, layer and camera mappings, compilation after removal
and byte-for-byte undo. Run `node scripts/test-tool-panel.ts` for the native macOS test.
It starts a disposable project on 127.0.0.1:8790, exercises both themes and two live replacements,
then records, replays, and keys the inline example before checking seven undos. Screenshots go to `out/studio-nsh`.

## 2. Finding a camera angle

<a id="camera"></a>
_Prototype for #1408._

Copy [shot.tsx](../../examples/camera-pad/shot.tsx) to a project's compositions folder.
Pass the text of [orbit.tsx](../../examples/camera-pad/orbit.tsx) to `put_tool_panel`.
Open the shot and the Orbit panel. The playhead picks the active top-level camera.
The shot supplies a fixed point in world space, `target={[530, 360, 0]}`.
Orbit needs a constant positive lens and a literal target, with no parent or rotateX/rotateY offsets.
Use a fixed camera height for this move.

Scroll with two fingers over the pad or drag it. Horizontal travel orbits up to half a turn
either way. Vertical travel halves or doubles the starting radius. A diagonal does both.
A and D steer around the subject. W moves in and S moves out. Use the buttons or focus the pad
to use the keyboard. The camera keeps looking at the target. Focus distance follows the
distance to it, including the height difference. The lens stays fixed.

Take time to find the end pose. Cancel drops it. Apply eases from the starting pose to
that pose in 1, 2 or 3 seconds, shortened to fit the shot. An orbit replaces x, z and
focusDistance together, including a constant value when needed to keep the target in focus.
Camera keys use composition time from the camera's start. Layer keys use local time.
Undo restores the previous curves together. The move survives removal of the tool.

For the same edit from an agent, call `tool_gesture_target` with
`{"path":"compositions/shot.tsx","element":"rig"}`. Copy the four fields above and
set `points` to `"pullBack"` for a straight retreat, or supply a timed path starting at
`{"ms":0,"x":0.5,"y":0.5}` and ending by `maxMs`. The host samples the arc between sparse
points so that a half turn follows the subject around instead of crossing through it.

The `dolly` preset maps horizontal travel to camera x and vertical travel to z.
For other controls, [panel.tsx](../../examples/camera-pad/panel.tsx) links z and focusDistance
to one input. A mapping names a Camera or Layer and up to six distinct numeric attributes.
Each channel names the input axis and its signed change from centre to edge in `by`.
The host validates channels and preserves untouched axes. Tool code receives no input events.

## 3. A control in the properties of a composition

<a id="inline"></a>
_Prototype for #1408._

Keep choosing a field from its value kind when the author says nothing. A composition
can suggest a built-in control with the JSON in its existing `export const meta`.
The same rows show under the preview tabs or in Properties. Nothing has to be installed.
See [inline.tsx](../../examples/camera-pad/inline.tsx).

```tsx
// prettier-ignore
export const meta = {"controls":[
  {"element":"rig","type":"orbit"},
  {"element":"badge/ring","attr":"w","type":"slider","min":80,"max":440,"step":2}
]};
```

Write strict JSON, including double-quoted keys. A slider replaces the numeric field for
a node under a layer. The diamond and the existing keyframe write path stay in place.
Unknown hints, invalid ranges and other value kinds keep their usual fields. The list
accepts up to 64 hints. The metadata reader never executes an expression.

The active top-level camera can ask for `orbit`, `dolly`, or `pad` with explicit camera
channels. For example, give roll alone a horizontal control with
`{"element":"rig","type":"pad","channels":[{"attr":"roll","input":"x","by":30}]}`.
The first matching valid hint wins. A request to `tool_gesture_target` with `inline:true`
uses the file's own binding. When applying, the host reads it again and checks it against
the original request. This cannot install a panel or run guest code.

## 4. Recording against playback

<a id="record"></a>

Start with the pad at rest. Record plays from the start of the camera. Use a trackpad,
drag or hold WASD. Speed ramps up and decays on release. Simultaneous directions work
without waiting for keyboard repeat. A shot with a music track can use `add_sound`.
During recording the TSX preview monitors the first overlapping local `Audio` under
`media/`, directly under the composition. It accepts a
constant offset and volume. This monitor does not mix multiple tracks or apply fades.

Each displayed frame supplies its time before the Studio throttles playhead redraws.
Capture keeps the raw take in memory until Apply or Cancel. Stop, pause or the end
of the shot ends the take. Replay auditions the smoothed move against the same music without writing. Losing the active window or a conflicting edit drops it.
Apply replaces the mapped curves from the shot start, including any later keys.
Use Undo to recover the entire previous edit. There is no partial retake here.

An agent uses the same `apply_tool_gesture` with `recorded:true` and ordered integer
milliseconds through `recordMs` (the shorter of the shot and 120 seconds, up to 8192
samples). Ordinary gestures keep their three-second limit. Record stationary points
during holds. The host samples a uniform path, smooths both inputs with a short
triangular window preserving the endpoints, maps to parameter values and removes
redundant keys together across channels. It measures error after the mapping to
preserve curved moves and stores ordinary editable TSX keys.

## 5. Controls for node and Code layer parameters

<a id="parameters"></a>

Put [parameters.tsx](../../examples/camera-pad/parameters.tsx) and
[pulse.tsx](../../examples/camera-pad/pulse.tsx) side by side. Open parameters.tsx.
The first pad changes the spread and radius on an instance of Pulse. Select the
second control to change a Rect's width and opacity together with one slider.
The third control edits radius alone. The imported file stays unchanged.

```tsx
// prettier-ignore
export const meta = {"controls":[
  {"element":"pulse","type":"pad","channels":[
    {"attr":"spread","input":"x","by":160},
    {"attr":"radius","input":"y","by":-100}
  ]},
  {"element":"meter/bar","type":"slider","channels":[
    {"attr":"w","input":"x","by":330},
    {"attr":"opacity","input":"x","by":0.45,"min":0,"max":1}
  ]},
  {"element":"pulse","type":"slider","attr":"radius","min":20,"max":280,"step":1}
]};
```

- Name an element by unique id or by its path, including the layer for repeated node ids.
  Give the instance actual numbers or numeric keys in the composition. For a Code
  layer use the parameter names from its TSX file's `params` on the instance.
  An Html page uses `param:size` for the parameter named size. For example, bind
  `{"element":"page","type":"slider","attr":"param:size","min":0,"max":160,"step":1}`
  to `<Html id="page" src="pages/test.html" w={320} h={180} param:size={80} />`.
  Previewing the page itself requires a page renderer.
- A pad uses x and y. A slider uses x. Each control has one to six distinct channels
  across elements. With linear mapping, `by` is signed travel from centre to edge
  relative to the starting value. Optional min and max clamp each output. An absolute slider uses
  attr, min, max and step instead of channels. No declaration changes the value's type.
- A drag previews changes. Press the diamond to key all mapped values at the playhead,
  keeping the other keys. To record, start at rest, press Record, move, stop, replay
  and apply. A take starts when all its targets are active together.
  The play bar shows each bound track once even when several controls share it.
  A component instance's numeric parameters use its own clock. Its placement follows
  its parent. The playback clock and the key times are converted in both directions.
- A missing number, an expression, a wire, a structural attribute or a retimed
  ancestor does not provide a binding. Invalid declarations leave ordinary fields
  available. Before a generic gesture writes, the host checks the target again and
  compiles the proposed TSX with its imports. A rejected channel rejects the whole edit.
- For an agent, call `tool_gesture_target` with `inline:true`, path and element.
  Pass `control` (zero-based index in controls) to choose between bindings. Copy
  path, element, control, revision and before into `apply_tool_gesture`. For a
  single key use `keyTime` in composition seconds and one point at ms zero. For
  a take use `recorded:true` and ordered points, starting at homeX (0.5 for
  relative controls) and y 0.5. Check the returned recordMs before sampling.

## 6. One gesture across several elements

The binding lives in the composition. The agent can give a control a title, select
a different element on each channel and combine functions in order. The Studio
evaluates these data declarations. There are no callbacks in a composition.

```tsx
// prettier-ignore
export const meta = {"controls":[
  {"title":"Pulse + meter","element":"pulse","type":"pad","channels":[
    {"attr":"radius","input":"x","to":[80,272],"map":{"power":2}},
    {"attr":"spread","input":"y","to":[70,330],"map":["reverse","smoothstep"]},
    {"element":"meter/bar","attr":"w","input":"x","to":[160,960],"map":["reverse",{"curve":[[0,0],[0.5,0.3],[1,1]]}]},
    {"element":"lamp","attr":"opacity","input":"x","to":[0.12,1],"map":{"threshold":0.68}}
  ]}
]};
```

See [linked.tsx](../../examples/camera-pad/linked.tsx) with its sibling pulse.tsx.
At the centre, radius is 128, spread 200, bar width 400 and lamp opacity 0.12.
Move right to increase the radius, shorten the bar and light the lamp at 0.68.
The second control, Balance, drives the opacity of two different elements.

Each channel reads the same input sample. Its optional `map` takes one step or
an array of one to eight steps, left to right. All inputs and outputs are in [0,1].

| Step                              | Result for input u                                                             |
| --------------------------------- | ------------------------------------------------------------------------------ |
| `"reverse"`                       | 1 − u                                                                          |
| `"smoothstep"`                    | u²(3 − 2u)                                                                     |
| `{"power":2}`                     | u raised to an exponent from 0.05 through 32                                   |
| `{"threshold":0.68}`              | 1 at or above the threshold, otherwise 0                                       |
| `{"curve":[[0,0],[0.5,1],[1,0]]}` | Linear between 2–32 points. X increases strictly from 0 to 1. Y can turn back. |
| `{"bezier":[0.42,0,0.58,1]}`      | Cubic Bézier from (0,0) to (1,1), with two control points in the unit square   |

With F the combined function (identity if omitted), choose one output rule.
`to:[a,b]` gives a + (b − a) F(u). `by:d` gives base + 2d (F(u) − F(0.5)),
so the centre stays at the authored value even for an asymmetric curve. Output
limits apply last. Use channels for mapped sliders too.

The control's element and all destinations must have a common time interval in
the same composition. A channel inherits the control's element unless it names
another. Each destination attribute can appear only once. The host checks the
whole snapshot again before writing. Preview updates all targets together.
Recording smooths the input first. On linked or transformed tracks the host
samples that input at composition frames, maps each sample and simplifies the
outputs together. Thresholds use hold keys. The host translates times into each
track's clock, preserving existing keys outside the linked or transformed take.
A diamond writes all values at the playhead in one edit. Undo restores them
together. The results are ordinary keys. Editing one output later does not
recalculate the others, and removing the declaration leaves playback intact.

## 7. An input source drives an axis on the playback clock

<a id="control-inputs"></a>
_New in #1408._

A control may declare `source` in `meta.controls`. Without it the existing
pad accepts dragging, scrolling and WASD and the existing slider accepts a
drag. One manual source on a pad drives both axes. A scalar source drives x.
A pad can instead use `{"x":sourceX,"y":sourceY}`. Declare a source for every
axis read by a channel. A slider uses x only. Invalid declarations leave the
ordinary fields available.

```tsx
// prettier-ignore
export const meta = {"controls":[
  {"title":"Follow the beat","element":"pulse","type":"pad",
   "source":{"x":"trackpad","y":{"type":"beat","bpm":120,"decay":0.25}},
   "channels":[
     {"attr":"spread","input":"x","to":[60,340]},
     {"element":"lamp","attr":"opacity","input":"y","to":[0.1,1],"map":{"power":2}}
   ]}
]};
```

| Source                                              | Normalized value                                                                                                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `"mouse"`                                           | A drag in the control. A trackpad click and drag can also deliver a pointer gesture.                                                                                     |
| `"trackpad"`                                        | Horizontal and vertical scroll deltas. A wheel can send the same events.                                                                                                 |
| `"wasd"`                                            | Focus the pad, then hold A/D for x and W/S for y. Speed ramps up and down. The on-screen buttons use the same motion.                                                    |
| `{"type":"audio","element":"music","gain":3}`       | RMS of 20 ms of mono samples from the named Audio element, multiplied by its volume and gain, clamped to 0–1. Gain defaults to 1, range 0.01–100.                        |
| `{"type":"beat","bpm":120,"offset":0,"decay":0.18}` | Zero before the offset in composition seconds. At each beat the value jumps to 1 then falls linearly to zero over decay seconds. BPM is specified by the author (1–600). |
| `{"type":"midi","channel":1,"cc":74}`               | Last matching MIDI Control Change value divided by 127. Channels 1–16 (default 1), CC 0–127.                                                                             |

See [inputs.tsx](../../examples/camera-pad/inputs.tsx) and pulse.tsx. Supply
media/beat.wav in the project. Audio reads a top-level Audio element with a
literal project file, volume and offset. Its time group is respected. Both
axes can use the same track with different gain. One track is monitored. This
version does not follow loops or speed changes. No microphone is used.

Preview and Record prepare the clock inputs before playback. Stop preview to
keep the current values. The diamond on numeric controls samples the playhead.
Record takes the shared window from the start, up to 120 seconds. Clock inputs
are sampled at the composition rate up to 60 Hz. Manual axes are smoothed on
replay. Timing of the beat and the audio envelope is retained even if the
preview skips pictures. Apply commits the mapped numeric keys in one edit.
The saved composition plays with no connected device.

Press + MIDI to listen explicitly. The macOS prototype uses the system Swift
toolchain and CoreMIDI. A host exposing Web MIDI can request access without
SysEx. Choose the channel and CC in TSX. Matching devices share that input.
Disconnect before changing devices and reconnect afterwards. Cancel, finishing
a recording or leaving the control releases its listener. The project can
supply numbers only. The host owns the receiver code.

For an agent, call `tool_gesture_target` with path, element, control,
`inline:true` and `sample:true`. Supply optional ordered `midi` events such as
`[{"ms":0,"channel":1,"cc":74,"value":0},{"ms":600,"channel":1,"cc":74,"value":127}]`.
Copy path, element, control, before, revision and points to `apply_tool_gesture`
with `recorded:true`. Replace the manual axes of the points with the performance
if needed. For one key, pass a single point at ms 0 and keyTime in composition
seconds. A read without sample returns the source description without decoding.

The split lets a person perform one axis while the other stays on the beat.
Only the resulting keys affect rendering. Device access and playback timing
stay with Studio. See test/tool-bindings.test.ts and studio/test/tool-panel.test.tsx.

## 8. Several controls share one recording

<a id="control-console"></a>
_New in #1408._

A control console groups controls by id, in display order. Add
`"console":{"title":"Live set","controls":["motion","rhythm","light"]}`
beside `controls` in the JSON exported as `meta`. Give each control in
that list a matching `id` and optionally a `title`. Use 1 to 12 distinct
ids, each starting with an ASCII letter and at most 48 letters, digits,
underscores or hyphens. The console groups the listed controls. Other controls stay
available independently.

In examples/camera-pad/console.tsx, drag the Motion pad horizontally with
the mouse and scroll vertically on the trackpad. Hold A or D to change
the balance between two elements. The music and the beat drive two more
tracks. Supply media/beat.wav as in section 7. Each axis can also take a
MIDI input. The host shares one listener, routing by channel and CC across
connected inputs. Two devices sending the same pair drive the same input.
The first audio input is monitored during recording.

Studio uses one playhead for the intersection of the controls' active
times. Optional console `from` and `to` narrow this interval in composition
seconds. Record starts playback, Stop ends capture and Replay auditions
the take. Cancel discards the draft. Apply writes the ordinary numeric
keys with one undo. Each control contributes its current value throughout,
so a stationary input can replace previous motion with a hold. Each
parameter has its own track and keeps keys outside the recorded interval.
A threshold can change abruptly without introducing extra camera keys.
Two controls cannot write the same parameter. Select one track before
recording to hear and see the rest while replacing only that parameter.
Even the other axis of the same pad stays untouched.

Call `tool_console_target` with `path`, optionally `track` (one returned
element path and attribute, e.g. `pulse/radius`). With `sample:true` this
prepares the automation and any supplied MIDI events as in section 7.
Replace the manual coordinates with the performance. Pass `path`,
`before`, the same optional `track` and `takes` to `apply_tool_console`.
Each active control supplies one `{id,points}` with 2 to 8192 normalized
x,y samples on an increasing integer millisecond clock. All start at zero
and finish at the same time within the returned window, up to 120 seconds.
Changing the source file or switching tracks invalidates the snapshot.
The operation validates the entire composition before the one write.
Only the resulting keys are needed at render time.

See test/tool-console.test.ts and scripts/test-tool-panel.ts.

## 9. A control follows its destinations in Properties

<a id="control-placement"></a>
_New in #1408._

The composition declares controls in its metadata. The attributes that
receive their values still belong to the targeted elements. Studio looks up
every output by its resolved path. If they belong to one element, that element owns
the control. An explicit Layer also owns controls on its nodes. A camera
or a directly placed component owns its own controls. Only a binding
across elements appears at composition level. Classify the entire console
before arming a track so it stays in place during a retake.

The preview tab column owns the hierarchy. A row selects an element and
seeks to its start if it is outside the current frame. The Properties
panel follows that selection. Selecting the composition tab again clears
it. Closing Properties puts the editor inline. The graph has its own
panel, and the preview header opens the authored TSX. Finish or discard
a take before moving its controls. Unmounting cancels the draft.

The console writes ordinary attribute keyframes on Apply. Existing keys
inside the recorded interval, including both endpoints, are replaced on
every armed output, even a stationary one. The take displays the number
of affected keys before Apply. Other keys keep their times and values.
Interpolation into or out of a changed boundary can still change.

Use the shared Studio Slider for scalar controls. An explicit device
binding can drive the handle without accepting pointer edits. A pad shows
two coordinates and uses the theme's state colors. Independent automatic
inputs show separately labeled levels. The wide layout shows the output
paths alongside each name. Hover a name to see all paths in either layout.
See test/tool-console.test.ts and studio/test/tool-panel.test.tsx.

## 10. Record the control and bake its results on request

<a id="independent-controls"></a>
_New in #1535._

A numeric control can own its recording. In [controls.tsx](../../examples/camera-pad/controls.tsx),
Wind drives the width of the ring and the height of the bar in opposite directions.
Size belongs to the badge layer and drives only the height of the ring.
Key or record Wind once and edit either formula to try a different response.

Declare an untimed top-level `<Null id="wind" value={0.5} />` before its readers.
The value can also be ordinary numeric keys. In the composition's strict JSON
`meta.controls`, use `{"element":"wind","attr":"value","type":"slider","min":0,"max":1,"step":0.01,"scope":"composition"}`.
For a layer use `"scope":{"layer":"badge"}`. Scope chooses where the control
appears. A node in either layer may read it with `w={t => 80 + 240 * prop("wind", "value")}`.
The compiler shares the input keys with each reader. This limits dependencies to
earlier numeric tracks and keeps evaluation independent of playback order.
Existing direct controls still write their own targets.

Use `tool_gesture_target` with `inline:true`, then `apply_tool_gesture` to key
or record the input. A console can also address this track by its control id.
Leave the expressions live while people still want to tune the input. To edit
the resulting keys directly, preview with `control_bake_target` and confirm with
`bake_control` using the same path, element, control index and options plus the
returned `before`. One undo restores all the links. The input stays in the
composition. A second bake requires linked expressions, so it cannot regenerate
keys edited after a bake.

The compiler samples the active composition frames of each destination and
writes times relative to its start. For a delayed top-level letter, `t` is local
and a keyed control remains on the composition clock. Only bindings the compiler
can already read are eligible. A changed source, mixed dependencies, a remapped
clock or more than 36,000 scalar samples stops the whole edit.

By default consecutive identical holds collapse. Pass `perFrame: true` to keep
every sample. Alternatively, request maximum absolute errors by attribute, for
example `tolerances: { y: 0.25, scaleY: 0.002 }`. A zero or omitted tolerance
keeps exact holds. The fit divides motion at rests and turns, keeps a one-frame
step as a hold and uses the same cubic fit as `set_param`. It keeps the exact
holds if the fit saves no keys. A channel longer than 512 frames skips the
quadratic search. A fit that misses tolerance when compiled falls back to
holds. If those fail the check too, nothing is written.

Each preview target reports the first composition frame (`first`), `sampled`
and `keys` counts, `maxError` in the attribute's unit, `worstFrame` on the
composition clock and `fallback` for a skipped or failed fit. Both operations
compile the proposed source and check every active frame. Subframe motion can
differ after sampling, including during slow playback and motion blur.

Enforced by `test/tool-bindings.test.ts` and the compiler tests in `engine/format/src/format.rs`.

<a id="bake"></a>

### Bake one expression from its row

_New in #2009._

A property written as a numeric expression bakes on its own, without a Null or a
control: `y={t => 500 + 100 * sin(t * 3)}`, a step such as `t < 1 ? 0 : 50`, a
`clamp`ed stretch that rests, or a binding such as `prop("height", "value")` that
the compiler can evaluate alone. `expression_bake_target` previews one
`{path, element, attr}` and `bake_expression` writes it with the returned `before`.
Only that attribute changes: other attributes reading the same input stay live,
and a control keeps its track. A control's own entry still bakes every property
it drives together, or none.

Both entries share the sampling, the fit and the check above. The window is the
target's whole active span on whole composition frames; a `clamp`, condition or
period in the formula decides values, never the span, and there is no custom
range (that is #2010). `tolerance` is one absolute error in the attribute's unit;
`perFrame` keeps every frame. The revision covers every imported file and the
options, so a preview made with other options, or before an edit to the file,
its imports or `moga.json`, is refused, and so is a hand edit made since.

A refusal carries a code the Studio words in its language (`core/error-code.ts`,
`bake/*`): not a number, not an expression, an expression that reads copies,
units, component parameters, layout or a live measure (`bake/context`), a
remapped clock (`speed`, `time`, `fps`, `offset`), a window with no visible
frame, the 36,000-sample limit, or keys that could not reproduce a frame.

In the Studio a numeric expression row has a bake button (`studio/features/bake-panel.tsx`),
and a control's 烘焙关联属性… opens the same panel: 精确去重 (default), 逐帧保留 or
自动简化 with a tolerance per attribute, then 预览 shows each target's window, frame
and key counts, its largest error and frame, and any fallback, before 应用. Changing
an option drops the preview. These operations are for people: neither is offered
to agents over MCP (`agent/tools.json`, `OUTSIDE_OPS`).

Enforced by `test/tool-bindings.test.ts`, the compiler test in
`engine/format/src/format/controls.rs` and `scripts/test-bake-expression.ts`.

## 11. Extensions: manifest, grants and the panel SDK

<a id="extensions"></a>
_Proposed in #1407 and #1408, part of #1405. Nothing in this section is built. Sections 1–10 describe what is._

A creator asks an agent for a wind controller, drags it to set direction and strength, keeps it for
other projects and can remove it without losing the work. Section 1 rules out callbacks and
operations in tool code until a separate decision. This is that decision. `put_tool_panel` stays
as it is until the SDK covers it.

### Where things stand

| Piece                                                                 | State                                                                                                           |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| One data-only `GesturePad` per project, bindings, recording, consoles | Merged (#1517, #1535), sections 1–10                                                                            |
| `performance_keys`, `set_tsx_attrs`                                   | Merged. `set_tsx_attrs` has no check for a file changed since it was read                                       |
| HTML plugins (`plugins/<id>/plugin.json`)                             | Removed with no migration (#1597, [decision](studio.md#no-plugins)). There is no reader to extend               |
| Replacing a tool while its native host keeps its state                | Shown only by the #1406 prototype, one button on macOS. Its branch `codex/nsh-panel-prototype` was never pushed |
| Manifest, installation, grants, tool code that keeps running          | Not started                                                                                                     |

### The manifest

An extension is a folder with `extension.json` and its source:

```json
{
  "manifest": 1,
  "id": "@acme/wind",
  "version": "1.0.0",
  "title": "Wind controller",
  "moga": ">=1.0.0 <2.0.0",
  "sdk": 1,
  "contributes": {
    "panels": [{ "id": "wind", "title": "Wind", "entry": "panel.tsx" }]
  },
  "grants": { "operations": ["read_tsx", "performance_keys", "set_tsx_attrs"] }
}
```

- `id` is a package name and never changes. A copy on this computer that has not been published uses
  `@local/<name>`. `@moga/` is reserved: only an installation the Hub says MOGA published may use it.
  Two sources with the same id never merge. The second is refused with the first one's source named.
- `version` is semver. An installation is kept by the content hash of its folder, so one version
  cannot have two contents.
- `moga` is the range of MOGA versions and `sdk` the major version of the API. Outside either, the
  extension stays installed and disabled, and says why.
- `contributes` has five optional lists: `panels`, `operations`, `components`, `nodes` and `skills`.
  Every id is local to the extension; its full name is `<extension id>/<local id>`, so a contribution
  can never take the name of a built-in operation or panel. The first version accepts `panels` only
  and refuses the others as unsupported. Components and node shaders keep their present package format.
- An unknown field, a path outside the folder or a symbolic link refuses the whole manifest before
  any code runs.

Extensions are installed on the computer, in the MOGA home, not in the project. A project may record
which extension it was made with, as a name to suggest. Opening a project never installs, enables or
runs one.

### Grants

A grant belongs to one extension id, one project and the list the person accepted. It is kept on this
computer, is never synced and never travels in a package.

| Access                                            | First version                                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| The current selection, playhead and theme         | Given to an enabled panel, for its own project only                      |
| Operations named in the manifest                  | Asked for on enabling. Each must be on the host's list of grantable ones |
| Network, processes, files by path, other projects | None. A manifest that asks is refused                                    |
| Granting, installing, settings, sign-in, the Hub  | Never grantable                                                          |

The grantable list starts as `read_tsx`, `performance_keys` and `set_tsx_attrs`. It is an allow-list
because the flags on an operation (`mutates`, `writes`, `openWorld`) describe its effects, not its
reach: an operation that reads a path from its input can read any file. A wider list needs a rule
for each operation's input.

**One check.** The context of a call gains `extension: { id, installation, project, lease }`, set by
the host. Guest code never sees the server's address, a token or this object. `registry.run` checks
the grant before it reads the project, converts it, validates or logs the input. The Studio, CLI, HTTP
and MCP therefore meet the same check when they act for an extension. A person or agent calling an
operation as themselves is unchanged.

**Nested calls** keep the context, and each is checked again, so a granted operation cannot reach one that is
not. Two kinds of code go around `registry.run` today: eleven calls run another operation's `.run()`
directly (nine in `ops/registry.ts`, one each in `elements.ts` and `note-frames.ts`). Before any such operation
becomes grantable, its call moves to `runOperation`, and a lint rule keeps new ones out.

**The end of access.** Enabling makes a lease. Disabling, uninstalling, switching project or an incompatible
update ends it: the host drops the guest, its listeners and its preview, and aborts what is running.
The lease is checked again under the project's lock, just before a write, so an answer that arrives
after a switch is rejected and cannot land in the next project. A write already committed stays, with its undo.

**Updates.** An update that asks for the same grants or fewer keeps them. One that asks for more waits,
disabled, with the old version still working, until the person accepts the difference.

A refusal has a code, `extension/denied`, `extension/stale` or `extension/incompatible`. Its log line has the
extension, the operation and the code, never the input.

### Tool code and composition code

Both are TSX, and nothing else is shared:

|              | Composition TSX                       | Tool TSX                                    |
| ------------ | ------------------------------------- | ------------------------------------------- |
| Lives in     | `compositions/`, `components/`        | An installed extension's folder             |
| Read by      | The engine's compiler, as a document  | esbuild, then QuickJS                       |
| Runs         | Never; it is evaluated as data        | While its panel is open and its lease holds |
| Imports      | Compositions, components and packages | `@moga/panel` and the extension's own files |
| When drawing | Every frame                           | Never: no preview or render waits for it    |

A composition that imports an extension, or an extension that imports a composition, does not compile.

Each extension gets its own QuickJS runtime in a process apart from the Studio. Section 1's
limits on source, heap and stack stay. Code gets 200 ms to load and 4 ms for an input event, with input events
joined to one a displayed frame. A handler that overruns is stopped and the take is dropped; three in a row
disable the panel until it is opened again. Memory and CPU come from the host's [accounts](resources.md).
A separate process contains a crash; it is not a system sandbox on its own, which must be reviewed before
the Hub distributes extensions.

### The panel SDK

`@moga/panel` version 1 is what the wind controller needs. Panel code returns a description, the
host checks it and draws its own NSH controls, so focus, layout, theme and accessibility stay the Studio's.

```tsx
import { definePanel, Pad, useTarget } from '@moga/panel';

export default definePanel(() => {
  const wind = useTarget({ params: ['direction', 'strength'] });
  return (
    <Pad
      label="Wind"
      disabled={!wind.ready}
      onInput={({ x, y, shift, start }) => {
        const dx = x - 0.5;
        const dy = 0.5 - y;
        const strength = Math.min(1, 2 * Math.hypot(dx, dy));
        const held = shift || strength < 0.02;
        const direction = held ? (wind.last.direction ?? start.direction) : wind.unwrap('direction', (Math.atan2(dy, dx) * 180) / Math.PI);
        wind.preview({ direction, strength });
      }}
      onEnd={() => wind.commit()}
      onCancel={() => wind.cancel()}
    />
  );
});
```

| The SDK gives | What it is                                                                                                                                                     |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Selection     | `useTarget` names the parameters it needs. The person binds each to a number on the selected element. The panel sees those values and ranges, not the document |
| Parameters    | Numbers and numeric keys that sections 5 and 10 can already bind. An expression, a wire or a retimed ancestor leaves the panel disabled with the reason        |
| Playhead      | Composition and element time, as events. Reading only: the host plays and seeks                                                                                |
| Theme         | Light or dark, for choosing between descriptions. Colours are the host's                                                                                       |
| Input         | Pointer, trackpad, keys and modifiers now, MIDI later, through the sources of section 7. The host owns the devices                                             |
| Cancellation  | Escape, lost capture or focus, a changed selection or file, and the end of the lease all call `onCancel`. The host has already dropped the preview by then     |

`unwrap` keeps an angle continuous, so a turn past 180° does not spin back. Holding Shift keeps the direction
while the strength changes. On release the host re-centres the direction on the held one, so steering
goes on without a jump.

**Preview.** `preview` hands the host numbers for the bound parameters. The host clamps them and draws them
as the Studio's pads are previewed now, in memory. No file, history entry or sync message is made.

**Commit.** The host, not the guest, keeps the timed values of the take and the fingerprint of the file at its start. On
`commit` it scales each parameter to 0–1 over the take's own range, calls `performance_keys` once for each with that range
as `low` and `high`, and passes all results to one `set_tsx_attrs`. That is one edit and one undo. It replaces
the whole animation of both parameters. Replacing only part of it is #1421 and is not in this design.
`set_tsx_attrs` gains an optional `expected`, the fingerprint `apply_take` already takes, checked under the same lock as
the write. The result must compile, or nothing is written. An agent makes the same edit with the same operations and no panel.

**Replacing on save.** In development, saving the source builds a new guest beside the running one. If it loads and its
description passes, the host swaps them between gestures. Selection, bindings, focus, playhead and the panel's place
belong to the host and stay. The guest's own variables start again. If the new one fails, the last good version keeps
working and the panel shows the error. The old guest's subscriptions end before the new one's begin.

**Uninstalling** ends the lease, then removes the folder and its grants. The composition holds only numbers and
keys, so it opens, plays and renders as before on a computer that never had the extension.

### The tracer bullet

The fixture is a composition with a particle layer, or a two-axis position if the solver has no second parameter, with `direction` and
`strength` as plain numbers. It is done when one person can install the wind controller from a folder in the real
Studio, drag for three seconds, undo once, save a broken and then a fixed version, uninstall and render.

| Check                                                                   | Headless | macOS, native GPU | Windows | Trackpad, by hand | MIDI device |
| ----------------------------------------------------------------------- | -------- | ----------------- | ------- | ----------------- | ----------- |
| Malformed manifest, taken id, reserved id, wrong host version           | 1st      |                   |         |                   |             |
| Two projects: a granted read, a denied write, a denied nested call      | 1st      |                   |         |                   |             |
| A stale request after switching project; more grants on an update       | 1st      | 1st               | 2nd     |                   |             |
| A denied call changes no file and logs no input                         | 1st      |                   |         |                   |             |
| A guest that loops, fills its memory or crashes                         | 1st      | 1st               | 2nd     |                   |             |
| Drag previews; cancel, lost capture and a changed file leave no edit    | 1st      | 1st               | 2nd     | 3rd               | 4th         |
| Shift holds and releases the direction without a jump                   | 1st      | 1st               | 2nd     | 3rd               |             |
| One commit, one undo, the file byte for byte as before                  | 1st      | 1st               | 2nd     |                   |             |
| Replacement keeps host state; a broken save keeps the last good version | 1st      | 1st               | 2nd     |                   |             |
| Renders the same pixels before and after uninstalling                   | 1st      | 1st               | 2nd     |                   |             |
| Keyboard focus, light and dark                                          |          | 1st               | 2nd     |                   |             |

Headless tests drive the host with a recorded input script and a fake clock. They cannot show that a drag feels right, that
focus is visible or that the native preview keeps its frame rate. The order is the order of work: macOS on its default native GPU,
Windows, a physical trackpad, then MIDI. Linux follows Windows. The web version cannot preview a TSX composition
yet, so it can run the headless checks only.

Build it in three reviews: the manifest and grants with no guest code, the guest and SDK, then the wind controller in the Studio.

### Left out

Partial retakes (#1421), contributed operations, components, nodes and skills, agent discovery, distribution and rollback through the Hub, and
a panel that draws its own pixels. Each needs the grants above first.

### Provisional decisions

These answers let the work start. The owner has not reviewed them and may overturn any of them.

1. Grants are for one extension in one project. There is no "all my projects".
2. A `@local/` extension keeps its grants when its source changes on save, as long as the list of operations it
   asks for is the same. A different list asks again.
3. The first version offers only the controls the Studio draws. An author who needs another waits for MOGA to add it.
4. The raw take is kept after the panel closes, so it can be mapped again (#1408). The host keeps the last applied take of each
   bound target on this computer, beside the grants. It is never synced or packaged, and goes when the person clears it
   or uninstalls the extension. The composition never needs it.
