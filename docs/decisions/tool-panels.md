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
   A take has 2–1024 points with coordinates in [0, 1]. Integer milliseconds start at zero,
   increase strictly and end by 3000. The host checks the project, revision, file, layer,
   format, timing and mapped attributes before writing. A stale take needs a new read.
3. Call `remove_tool_panel` with its current `revision` to remove the tool. Playback and
   export read ordinary TSX keyframes. They need neither the panel nor QuickJS.

Run `node --test test/tool-panel.test.ts test/camera-pad.test.ts` with the engine built for WebAssembly.
It checks isolation, invalid replacements, stale takes, layer and camera mappings, compilation after removal
and byte-for-byte undo. Run `node scripts/test-tool-panel.ts` for the native macOS test.
It starts a disposable project on 127.0.0.1:8790, exercises both themes and two live replacements,
then checks three undos. Screenshots go to `out/studio-nsh`.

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
A and D turn by 15 degrees. W moves in and S moves out. Use the buttons or focus the pad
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
