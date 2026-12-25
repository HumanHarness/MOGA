# Camera layers

Date: 2026-12-12 · Status: **accepted 2026-12-12 by VeReach; partly built (see [Progress](#progress)).** Each rule borrowed from After Effects
still passes its A/B (below) before it is built as written.

How a camera works in MOGA 1.0, modelled on After Effects' camera layer. This document takes stock of what exists,
then decides each part: the camera as a layer, one-node and two-node cameras, the lens and depth of field, several
cameras over time, the switch that puts a layer in depth, parents and nulls, the camera tools on the preview, how it
is written in the TSX format, and how the timeline shows and edits it. It refines the "Cameras are layers" section of
[render-graph.md](render-graph.md#cameras-are-layers) and builds on [depth space](document-model.md#depth-space).

Every idea borrowed from After Effects is adopted only after it passes an A/B comparison (the last section lists
them). The engine draws in linear light ([colour.md](colour.md)), so depth-of-field and motion blur are averaged in
linear light; nothing here adds a Chromium path.

## Where it stands (feature/wgpu, 2026-12-12)

### The old TypeScript core (the Chromium stage)

- **The camera is a property, not a layer.** A composition or a group has one `camera` (`core/types.ts` `Camera`),
  compiled to a pseudo-layer `@camera` (`core/core.ts`). It spans its whole composition and has no start or end of
  its own.
- **What it is.** `x`, `y` (the world point at the frame's centre), `z` (push in or pull back), `zoom`, `roll`, `lens`
  (px; 0 is a flat camera), `focus` (a z, or `"@id"` that follows an element), `aperture`, `motionBlur` (the
  shutter). There is no rotation other than `roll`: the camera always looks straight down the z axis.
- **Elements face the camera.** In a depth space every element stays flat and parallel to the picture plane, placed
  and scaled by its `z` (`core/depth.ts` `project`). A turned element is a `tiltX`/`tiltY` drawn in its own
  perspective, and a card (`card` naming another element) turns with it as one plane (`runtime/depth.ts`).
- **What is not seen by it.** `fixed: true` is drawn on the frame, over the whole depth space.
- **Depth of field** is thin-lens: `aperture · lens · |1/d − 1/d_focus|`, capped at 120 px (`core/depth.ts`
  `lensBlur`). A flat camera blurs `aperture` px for each unit of z away from `focus`.
- **Shared spaces** (`space: "shared"`) collapse a nested composition into the outer depth space, as After Effects'
  collapsed 3D precomps do (`core/collapse.ts`). A project from before TSX that has one is
  converted to a `<Group>`, which does the same.

### The engine (`engine/format/src/format.rs`)

- **`<Camera>` is an element** of any container: `x`, `y`, `z`, `lens`, `zoom`, `roll`, `aperture`, `focus` (a number
  only), `shutter`. "The last camera in a container is the one used" (`fn camera`): it has no time range, so there is
  no switching between cameras yet.
- **A `<Group>` is a folder, also in depth** (`Node::folds`, `unfolded`). Under a camera with perspective each element of
  a group stands at its own depth among everything its container holds, so an element outside the group can pass between
  two inside it. Folding rows in the timeline never changes the picture. The group is still picked, hidden and measured by
  what it holds. A `<Layer>` or a `<Part>` is one picture at one depth, and so is a group that holds a camera or an
  adjustment, which act only on what is beside them.
- **The moga-promo fixes are in:** `front` (drawn over every depth, still placed and blurred by it), lines in depth
  (`<Path points>`) ordered piece by piece by depth, depth of field (`Cam::lens_blur`, the same formula), and motion
  blur from the camera's shutter and an element's own `motionBlur` (`cam_prev` is the camera a shutter ago).
- **Turning in depth** exists on `<Layer>` and an instance: `rotateX`, `rotateY`, `originZ` and its own `perspective`, drawn flat
  then laid down turned (a warp). It does not go through the camera.
- **Time** of an instance (start, duration, speed, offset, time remap, fps) is evaluated, and keyframes go through
  `eval::keys` (PR 1103): hold, linear, smooth, bezier, three handle modes, named curves, springs, and positions with
  a spatial path (`position={[{ at, value: [x, y], path: { in, out } }]}`, `eval::path`).
- **The converter** (`engine/convert.ts`) writes a composition's camera as one `<Camera id="camera">`, baked to a key
  every frame (`cameraProps` per frame), so a followed focus becomes numbers and the authored eases are lost.

### The Studio and the timeline

- There is **no camera row** on the timeline and no way to add, move or delete a camera from the UI. With nothing
  selected, the parameters panel shows the open composition's `@camera` values and keyframes (`adjusted.ts`
  `valueFocus`, `param-rows.tsx`), and `edit_elements` / `set_props` edit `@camera` like an element.
- There is **no 3D switch, no parent column, no null** and no camera tool on the preview. The preview's transform
  box (TB35, in progress) reports boxes in the camera's space (`parent`), but cannot move a camera.
- `studio/features/camera.tsx` is the webcam panel for screen recordings, unrelated to this.

### What is missing against After Effects

| After Effects                                                    | MOGA today                                           |
| ---------------------------------------------------------------- | ---------------------------------------------------- |
| a camera is a layer with in and out points; the topmost one wins | one camera per container, all the time               |
| one-node and two-node (point of interest) cameras                | neither: the camera cannot turn, only roll           |
| position, point of interest, orientation, X/Y/Z rotation         | x, y, z, roll                                        |
| zoom, focal length, film size, angle of view                     | `lens` (px) and `zoom` (a magnification)             |
| depth of field: focus distance, aperture, f-stop, blur level     | `focus` (a z or an element), `aperture`              |
| 3D layer switch; 2D layers are not seen by the camera            | everything in a depth space is in depth; `fixed`     |
| layers are planes that turn in 3D and are seen at an angle       | layers face the camera; tilt has its own perspective |
| parenting (transform only) and null objects                      | groups (also time and opacity) and cards             |
| orbit, pan and dolly tools; views other than the active camera   | none                                                 |
| camera layer, keyframes and motion path on the timeline          | parameters panel only                                |

## Decision

### 1. A camera is a layer

As in After Effects and as render-graph.md proposed:

- **A `<Camera>` has a time range** like any layer: `start` and `duration` (default: its container's whole time).
  It is not drawn.
- **Several cameras, the topmost live one wins.** At time t the active camera of a container is the last `<Camera>`
  in it (the last in the source is the topmost layer, as for drawing) whose range holds t. With one camera at 0–10 s
  below another at 0–5 s, the upper one is used for 0–5 s and the lower one for 5–10 s. A cut between cameras is a
  hard cut on a frame boundary.
- **No live camera.** A layer switched to 3D uses the default 50 mm lens. Layers saved before the switch
  keep their original projection, including gaps. See [Explicit layer depth](#explicit-layer-depth).
- **Motion blur across a cut.** The shutter's start is read from the camera active at t, evaluated a shutter earlier
  (`cam_prev` of the same camera), never from the camera that was active a shutter earlier, so a cut does not smear
  the first frame of the new shot.
- **Older documents** (`camera` on a composition or group) are read as one camera layer at the top of their
  container, spanning it.

### 2. One-node and two-node cameras

- **Position is the eye**, as in After Effects (revised 2026-12-12: the camera's values are After Effects' own, with
  MOGA's axes: z higher is nearer, so the default camera stands at `z = lens` in front of the plane drawn at life
  size). `position={[x, y, z]}` or `x`, `y`, `z`. Changing `lens` then zooms from where the camera stands, as After
  Effects' Zoom does, instead of moving it. The converter writes an old camera's `x`, `y`, `z` as the eye
  `(x, y, z + lens)` with the same keys, so no frame changes.
- **One-node** (the default): it looks where it is turned. `rotateX` (tilt, up and down), `rotateY` (pan, left and
  right) and `roll` (about the view axis), degrees, applied in After Effects' order (Y, then X, then Z). After Effects
  also has `Orientation` (an X/Y/Z triple that turns the shortest way); MOGA leaves it out, since two rotations that
  mean nearly the same thing are the camera's most common confusion. Spins of several turns are keyframed on the
  rotations.
- **Two-node:** `target={[x, y, z]}` (After Effects' point of interest) is a point, keyframed as a 3D position; the
  camera looks at it at every frame, `rotateX`/`rotateY` then add to the aim, and `roll` still turns about the view
  axis. Following an element is a live value (section 4a): `target={positionOf("hero")}`.
- **Auto-orient along its path:** `orient="path"` turns a one-node camera along its position's motion path (After
  Effects' Orient Along Path). Lint refuses `orient="path"` together with `target`.

#### Following the motion path (#1641)

The engine samples the eye after the full parent transform, including depth scale.
It looks from the current sample to the next frame, so a corner or reversal takes
its outgoing direction. If that displacement vanishes it uses the arriving
direction. On a keyed hold it searches earlier key boundaries for the last
arrival, then later boundaries for the first departure. Without any such motion
the base direction is world −Z. This rule never reads the previously displayed
frame. Offsets rotateX and rotateY apply after orientation, with roll about the
view axis. A change of camera has no bearing on either trajectory.

The Camera's Transform row offers manual, target and path. Each switch writes
both affected attributes together. Target starts at the composition centre at
z = 0. Undo restores the previous attributes, including any target keys.
For a path Camera edit its position or rotation offsets directly. Orbit, pan,
dolly and look_at require switching to manual or target first. The camera
layer uses the movie camera icon and red label unless the author chose a label.

`camera_rig {composition, cuts:true, at, camera}` reads the selected camera
even under another camera. `local.orient` is "path" or null, and `world.forward`
is the final direction. In the TSX file, use `orient="path"` to follow position,
`target={[540,270,0]}` to aim at a point, or omit both for manual rotation. A single undo takes back the switch.

### 3. Lens

- **`lens` stays the one stored value**, in px: the distance from the eye to the plane drawn at life size. It is
  exactly After Effects' `Zoom`, so a value copied from After Effects means the same here.
- **Written as millimetres too.** `lens="50mm"` reads as a focal length on a 36 mm wide film (After Effects' default
  film size), turned into px by the composition's width: `lens = width · mm / 36`. Like `"80f"` for times, the unit is
  written and the source keeps it; the Studio shows lens in mm, the angle of view
  (`2 · atan(width / 2 / lens)`) and px side by side. Keyframes on `lens` interpolate px, so a zoom moves evenly.
- **`zoom`** stays a 2D magnification of the result (not After Effects' Zoom): a punch-in that does not change the
  perspective. Between positive keys `a` and `b` the magnification is `a * (b / a) ** u` at eased progress `u`.
  Linear timing therefore doubles the image twice in equal time from 1× to 4×. This applies to existing TSX
  zoom tracks too. Keep exact key values and use ordinary numeric interpolation on segments touching zero.
  The engine samples the full ratio before the Studio rounds it for display.

### 4. Depth of field

- **`focusDistance` is a number** (px from the eye along the view axis), as After Effects' Focus Distance, and
  **`aperture`** (px) as its Aperture; the Studio also shows the f-stop (`lens / aperture`) and takes either. Both
  are keyframed like any number. With neither `focusDistance` nor `focusOn` the camera is focused on the plane drawn at life size
  (`focusDistance = lens`, After Effects' Lock to Zoom). After Effects' `Blur Level` is left out: it only scales
  `aperture`.
- **No `focus` attribute.** The earlier short form (a world z, or `"@id"`) is gone (revised 2026-12-12: a camera's
  focus is a distance, and a string on a number track hides that it is one). Following an element and switching
  between elements are live values (section 4a). The converter writes an old `focus` as `focusDistance` with live
  keys.
- **The blur** is today's thin-lens circle of confusion, from each element's depth along the view axis (not its z),
  averaged in linear light, still capped. A bokeh shape (After Effects' iris shape, rotation, roundness, highlight
  gain) is later and passes an A/B first.

### 4a. Following an element, and switching what is followed (MOGA's improvement on After Effects)

In After Effects one links focus to a layer with an expression (`length(position, thisComp.layer("Hero").position)`,
or Link Focus Distance to Layer, which writes that expression), and switching from one layer to another over time
means writing `linear(time, 3, 3.6, a, b)` by hand. MOGA keeps the expression and makes the switch a keyframe:

- **Measures as expression functions** (tier 2 of [tsx-expressions](tsx-expressions.md), read through the same
  dependency graph as `prop`): `depthOf("hero")` is that element's distance from the active camera's eye along its
  view axis (what focus needs), `positionOf("hero")` its anchor in the world (what a target needs). Both read the
  element at the time asked, so they follow it as it moves.
- **One subject.** `focusOn={ref("hero")}` follows the subject in this camera's container, using this camera's
  own view axis even when another camera is filming. It leaves the aim alone. A missing subject is `unknown-ref`,
  a reference loop is `measure-cycle`, and giving `focusDistance` as well is `camera-focus-conflict`.
  The camera rig and value probes report the resulting `focusDistance` in pixels.
- **A live key switches smoothly.** A key's value may be such a measure instead of a number:

  ```tsx
  focusDistance={[
    { at: 0, value: depthOf("title") },
    { at: 3, value: depthOf("title") },
    { at: 3.6, value: depthOf("hero"), ease: "inOut" },
  ]}
  ```

  Each key is worked out at every frame (the element's distance now, not where it was at the key's time), and the
  segment eases between the two live values: before 3 s focus stays on the title as it moves, from 3 to 3.6 s it
  pulls to the hero, then stays on the hero. A key's value may also be a plain number, so a pull can end on a
  distance. The same works for `target={[{ at: 0, value: positionOf("a") }, { at: 2, value: positionOf("b") }]}`, a
  camera that turns from one element to another, and for any number or point.

- **In the timeline** the track is a number track like any other: each key shows the number it has now and a link
  badge naming what it measures; dragging a key moves it in time; dragging its value turns it into a plain number
  (undoable). A key can be linked from the Studio by dragging an element onto it (`link_value`, section 6a).
- **For the keyframe model** (`eval::keys`): a key's value is either a constant or a small expression evaluated at
  the frame's time; timing, eases and handles are unchanged. A live value reading its own camera through another
  element is a cycle and refused, as any.

### 4b. Picking a focus target (issue 2001)

Decided 2026-12-19. Authoring and reading `focusOn` from the Studio, agents and MCP, with nothing new to discover.

- **In the lens group.** The Camera's 镜头 group in its tab shows 对焦目标: a list of the layers it may follow (those
  of its container and of the groups in it, as the engine finds them; cameras are left out of the list, an agent may
  still name one), with 无（手动距离） first. Beside a target, 定位目标 picks it on the preview and in the tab, and 清除目标
  goes back to a distance. Under it, 跟随 kiko or 手动距离 and the distance in focus at the playhead, the engine's own
  (`camera_rig`). Notes say when the focus cannot show: 光圈为 0 (every depth is drawn sharp, so focus changes
  nothing on screen) and another camera filming at the playhead.
- **One operation, no new tool.** `move_camera { camera, at, focus }`, beside orbit, pan and dolly: a layer id follows
  it, `null` goes back to a distance, a number sets the distance (keyed at `at` when the distance has keys, as every
  camera move is). It writes only `focusOn`, `focusDistance` and the parked line below, never where the camera stands
  or looks. `camera_rig` answers `focus` per camera (`cuts: true`, with `camera` even while another films; and in its
  pose read): `on`, `px` (the distance along that camera's view axis at `at`), how the distance is written, what is
  parked, `filming` and `notes`. Agents and outside MCP clients already have both (`agent/tools.json`), so tool
  discovery stays as it was.
- **A switch that loses nothing and never leaves the file invalid.** The engine refuses `focusOn` with `focusDistance`
  (`camera-focus-conflict`), so following a target takes the distance off in the same write and parks its source, as
  written (keys, live keys or an expression), in a comment line right above the camera
  (`{/* moga-parked focusDistance "…" */}`): it travels with the file through save, sync and reopen. Following
  another target keeps it parked; clearing the target puts it back exactly and drops the line. With nothing parked,
  clearing writes the distance it resolves to at `at`, so the frame at the playhead does not change. A number while
  a target is followed brings back what was parked, then keys it; a distance written as an expression is refused
  with what to do (`camera/focus_written`). One write is one undo.
- **Refused with what to do, and nothing written.** The target is checked against the file now (not the list the
  Studio last read), and the file is compiled before it is written: an unknown layer, the camera itself, or a loop
  (`measure-cycle`) answers `camera/focus_target` with the layers it may follow and `focus: null`. `camera_rig` on a
  file whose target was deleted by hand answers the same. Deleting a layer a camera follows is refused (the file would
  not compile); renaming one renames it in the camera's `focusOn` too (`core/tsx-edits.ts`).
- **Checked.** `formal/camera-focus` (`pnpm verify:camera-focus`: exclusive modes, atomic writes, undo, stale picks,
  deletes and loops, each guard with a configuration that breaks it), `test/camera-focus.test.ts` (the read against
  the view-axis distance of a parented, moving subject with a turned camera, at a cut, an overlap and a gap; an
  inactive camera edited), the seeded `test/tsx-camera-focus-monkey.test.ts`, and `node scripts/test-kiko.ts --focus`
  in the native Studio.

### 4c. Following a layer with a spring (issue 627)

Decided 2026-12-19. A camera's own place follows a layer, the engine working the spring out at render time, so a
follow is never baked into dense keys (the sample promo's camera was 1,886 keys a value, which played at about 8 fps
in the Studio and could not be edited by hand). Where it looks (target, rotation) and where it is sharp (focus, §4b)
are separate.

- **Written on the camera.** `follow={ref("carrier")}` names a layer of its container (or of a group in it, as
  `focusOn` finds one); `followSpring={{ bounce: 0.2, duration: 0.6 }}` is the spring by feel, the same as a key's
  `spring` (bounce 0 to below 1, duration in seconds; a spring token or `{ stiffness, damping }` too), default
  `{ bounce: 0, duration: 0.5 }`. While it follows, the camera's own `x`, `y`, `z` (or `position`) are its **offset**
  from the layer's centre, so the default `0, 0, lens` is the layer centred at life size, and an offset is keyed like
  any value (a drift at rest, a lead into a turn). x, y and z all follow, so a layer that dives keeps its size.
- **Not keyframable: the layer followed and the spring are one each per camera.** A fixed spring is a linear,
  time-invariant filter, which is what lets any frame be worked out on its own in closed form (below); a keyed one
  would need the whole history. Handing over from one layer to another is a `<Null>` followed by the camera whose
  `x`, `y`, `z` are live keys from `positionOf("a")` to `positionOf("b")` (§4a), which the spring smooths, or a cut to
  another camera. The offset keys as any value.
- **Stateless and cheap.** The eye at time t is the step response of a mass-spring-damper (the ease's `spring`, damped on
  the eye's own speed, so a moving layer is trailed by `2·ζ·v/ω`) driven by the layer's centre sampled once a frame
  and joined by straight lines, solved exactly between samples (a 2×2 free response and the lag of each stretch's
  speed). Before the camera's `start` the layer is taken as held, so the eye starts at rest on it. A frame reads a
  window ending at it: the camera's whole life when that is short, else the time the spring's slowest mode takes to
  fall to 1e-4 (0.73 s for the default; at most 20 s for a slow, bouncy one), started in the steady lag of the layer's
  speed there, within a hundredth of a pixel of the whole life. Nothing is kept between frames, so a frame scrubbed
  to, played, rendered on another worker or drawn for motion blur a shutter earlier is the same
  (`engine/format/src/format/follow.rs`). It costs one sample of the layer per frame of the window, not one key per
  frame of the film in the document, the timeline and the cache key.
- **Not with `parent` or `orient`** (`camera-follow-conflict`): a parent already carries it without lag, and the
  path a camera turns along is its own place. A layer that is placed by the cameras' depth is a loop
  (`measure-cycle`); an unknown layer or the camera itself is refused (`unknown-ref`, `measure-cycle`).
- **One operation, no new tool.** `move_camera { camera, at, follow }`: a layer id, or `{ on, bounce, duration,
  offset }`, follows it; `null` stops. Following parks the place it had (a baked path's keys, an expression) whole in
  a comment line above the camera (`{/* moga-parked follow place {…} */}`), travelling with the file through save,
  sync and reopen, and starts centred (or at `offset`); stopping brings it back exactly, or with nothing parked writes
  where the spring has carried it at `at`, so the frame there does not change. One write is one undo. Orbit, pan and
  dolly on a following camera move its offset. `camera_rig` answers `follow` per camera (`cuts: true`, and in its
  pose read): `on`, `spring`, how the offset is written and `offsetNow`, `parked`, `point` (where the spring has
  carried the layer) and `eye`. Agents and outside MCP clients already have both (`agent/tools.json`), so tool
  discovery stays as it was; the transitions guide follows natively instead of baking.
- **In the Studio** the camera's 变换 group has 跟随 under its rotation mode: the layers it may follow with
  无（自己的位置） first, 定位 and 停止跟随 beside a layer, then 弹性 and 滞后（秒）, each written once when let go, and a note
  that its position rows are now an offset (and that its earlier place is kept).
- **Renamed and deleted.** Renaming the layer renames it in the camera's `follow` (`core/tsx-edits.ts`); deleting it,
  or giving the camera a parent, is refused, since the file would not compile.
- **Checked.** `formal/camera-follow` (`pnpm verify:camera-follow`: offsets meant, no place lost, the file compiles,
  only the camera named changes, a scrubbed frame is a played one; each guard with a configuration that breaks it),
  the engine's tests against small steps and the ease spring, `test/camera-follow.test.ts`, the seeded
  `test/camera-follow-monkey.test.ts`, `test/camera-follow-surfaces.test.ts` (CLI, HTTP, stdio MCP and the agent write
  the same file) and `node scripts/test-kiko.ts --follow` in the native Studio.

### 5. In depth or flat: the 3D switch

- **A layer is in depth or flat.** In depth, the active camera sees it: it is a plane in the world, placed by its
  `x`, `y`, `z` and turned by `rotateX`, `rotateY`, `rotate` (its anchor may be set back with `originZ`), seen
  through the camera with real perspective (a plane turned away from the lens is drawn as the camera sees it, not
  facing it). Flat, it is drawn on the frame as on a screen in front of the lens, untouched by the camera: today's
  `fixed`.
- **The default does not change.** Without an explicit switch, elements in a container with a camera
  follow it unless `fixed`. Pressing the cube in the timeline or the open layer writes `threeD`.
- **Ordering, as After Effects composites.** Consecutive layers in depth are one depth run, sorted by distance from
  the eye along the view axis (lines in depth piece by piece, `front` over the run). A flat layer or an adjustment
  layer between them ends the run and is composited where it stands in the order. Today a fixed layer is drawn over
  the whole space wherever it stands; the new order changes pixels only where a flat layer sits under layers in
  depth, so it comes with a lint (`depth/flat-between`) first and a render version (`meta.render`) before it applies,
  as render-graph.md planned for adjustments.
- **Tilt becomes rotation in depth.** Under a camera, `tiltX`/`tiltY` and a group's `rotateX`/`rotateY` turn the plane
  in the world and are seen through the camera (the group's own `perspective` is ignored, with a lint note). With no
  camera they keep their own perspective, as today.
- **Planes that cut through each other** are not split (each plane is sorted whole, as in After Effects' Advanced 3D
  without intersections). Lint notes two planes in depth that intersect on screen for more than a few frames.

### 5a. Scale on each axis

<a id="scale-z"></a>

Scale is X, Y and Z, as position and rotation are. `scale` scales evenly; `scaleX`, `scaleY` and `scaleZ` stretch one
axis of the layer's own on top of it (the three multiply, and each has its own keyframes, so a bouncing `scale` and a
held stretch live together; nothing is joined as After Effects' Separate Dimensions does). A flat layer has no depth,
so `scaleZ` changes nothing on it. It stretches depth where a layer has some: what follows it (`parent`) stands at its
z times the parent's `scale × scaleZ`; a group with no place of its own (no x, y, z, rotate, scale, scaleX or scaleY,
so its camera still sees each child in depth) puts what it holds at their z times its `scaleZ`, groups in groups
multiplying; a line in depth (`<Path points>`) spreads its points' z by it; a page drawn outside gets it as the
parameter `scaleZ` ([html-pages](html-pages.md)). The value panel shows scale as percentages with a proportion lock
(UI state only, never written): locked, an edit changes `scale`; unlocked, it changes the stretch of that axis
([timeline §7.19](timeline.md#transform-box)).

### 6. Parents and nulls

- **`parent="id"`** links a layer's transform to another layer of the same container, as After Effects' parenting
  does: position, rotation (in depth too) and scale, never opacity, time or effects. A chain is allowed; a cycle is
  an error with its chain. A camera can have a parent and be one.
- **`<Null>` is a new kind of layer**, as After Effects' null object:
  - **What it has:** position (`x`, `y`, `z`), `rotate` (and `rotateX`, `rotateY` in depth), `scale`, an anchor
    (`originX`, `originY`, `originZ`) and a size (`w`, `h`, default 100 × 100, as After Effects' null), a time range,
    a parent of its own, and controls (section 6a).
  - **Never in a frame.** It paints no pixel in a render, a still, a preview frame or a frame key, and a click on the
    preview passes through it to what is under it.
  - **Drawn on the preview only while selected.** Selected on the timeline (or in the layer list), its box is drawn
    on the preview, outlined in its label colour with its anchor, and the transform box (TB35) moves, scales and turns
    it there like any element. It is reported by `boxes(t, ids)` only when asked for by id, never by a hit test.
  - **A controller.** What follows it, through `parent` or by reading its values (`prop("rig", "x")`,
    `prop("rig", "rotate")`, a control of section 6a), changes as it is dragged: one handle drives a whole set of
    changes. The usual rig is a camera parented to a null at the centre of a scene, the null turned on `rotateY` to
    orbit.
- **How they differ from what exists:** an instance holds what its file draws (its time, opacity, matte, blend); a parent
  only moves them. A card is a parent whose children are also drawn in its plane as one surface. The glossary's
  Card entry ("Avoid: parent, rig") changes to say how a card differs from a parent.

### 6a. Controls: a null as a control panel

After Effects puts Expression Controls (Slider, Angle, Checkbox, Color, Point, 3D Point, Layer, Dropdown) on a null
and lets other layers' expressions read them through the pick whip. MOGA gets the same from two things it already
has, so a control is not a new mechanism:

- **A control is a declared parameter.** It is declared exactly as a component's parameters are ([gpu-engine.md, the
  Code layer](gpu-engine.md#components-and-code-the-engines-own-element-format)): `type`, `default`, `min`, `max`,
  `group`, and a stable `id` apart from the name a person reads. Its value is any of the three forms, a fixed value,
  keyframes, or an expression (with `value` under it, [tsx-expressions](tsx-expressions.md#three-things-the-design-rests-on)),
  and it is a track on the timeline and a control in the parameters panel, keyframed like any value.
- **Other elements read it with `prop`**, tier 2 of [tsx-expressions](tsx-expressions.md#tier-2-what-makes-it-more-than-ae-next):
  `prop("rig", "spread")`, at another time too. What PR 1085 decided is what makes this safe: references go by
  element id, which is stable (birth stamps), so renaming a null or a control does not break them; the dependency
  graph orders the reads and refuses a cycle with its path (`rig.spread → a.x → rig.spread`); the cache key of
  whatever reads a control carries the control's value, so dragging the slider never leaves a stale frame.

```tsx
<Null id="rig" x={960} y={540}
  controls={{
    spread: { type: "number", default: 40, min: 0, max: 200, group: "Layout", id: "spread" },
    accent: { type: "color", default: "{md.sys.color.primary}", id: "accent" },
    lift: { type: "boolean", default: false, id: "lift" },
    aim: { type: "point3", default: [960, 540, 0], id: "aim" },
  }}
  spread={[{ at: 0, value: 20 }, { at: 2, value: 120, ease: "inOut" }]} />
<Repeat id="dots" count={5} x={t => prop("rig", "spread") * (i - 2)}>
  <Ellipse id="dot" w={24} h={24} fill={prop("rig", "accent")} z={prop("rig", "lift") ? 80 : 0} />
</Repeat>
<Camera id="cam" lens="50mm" target={prop("rig", "aim")} />
```

- **Kinds:** `number` (Slider; Angle is a number shown as a dial with `unit: "deg"`), `boolean` (Checkbox), `color`,
  `point2`/`point3` (Point, 3D Point: a handle on the preview, in the null's space), `choice` (Dropdown, `options`),
  `element` (Layer Control: an element id, so `prop(prop("rig", "target"), "x")` reads whichever element is picked).
- **On any element, a null by convention.** `controls` is allowed on any element (After Effects allows expression
  controls on any layer); a null is where a rig keeps them, since it draws nothing and is easy to find. A control
  nothing reads is a lint note.
- **Not a component.** A component's parameters shape what it draws; a null's controls drive other elements. A
  component written in TSX already is "a group with controls"; a null is the same panel without anything to draw.
- **In the Studio:** the null's row shows its controls under 控件; dragging a control's name onto another value
  (After Effects' pick whip) writes `prop("rig", "spread")` there, as one operation (`link_value`), which an agent
  calls too.

### 7. Keyframes and motion paths

The camera's values are keyframed as any value, in the model of `eval::keys` (PR 1103): hold, linear, smooth, bezier,
three handle modes, named curves and springs as presets, and the source writes the keys back.

- **Position and target are spatial and three-dimensional.** `position={[{ at, value: [x, y, z], path: { in: [dx,
  dy, dz], out: [dx, dy, dz] } }]}` and the same for `target`. This extends `eval::path` (today `[x, y]`) to three
  components; the timing of a segment (`ease`, `spring`, `in`/`out`) is separate from its route, as for elements.
  `position` together with `x`, `y` or `z` is a lint error (`position-and-xy`), as for elements; separate `x`, `y`,
  `z` keyframes are After Effects' Separate Dimensions.
- **Rotations** are plain numbers per axis (no orientation, so no quaternion interpolation).
- **The converter** stops baking a key per frame: a camera's authored keys and eases carry over, and an old `focus`
  is written as `focusDistance` with live keys (`depthOf("id")`, section 4a), and an old camera's `x`, `y`, `z` as
  the eye `(x, y, z + lens)`.

### 8. The TSX format

```tsx
// a two-node camera that pushes in and pulls focus, then a second camera that takes over at 4 s
<Null id="rig" x={960} y={540} rotateY={[{ at: 0, value: -20 }, { at: 4, value: 20, ease: "inOut" }]} />
<Camera id="wide" parent="rig" lens="35mm"
  position={[{ at: 0, value: [0, 0, 400] }, { at: 4, value: [0, -40, 0], path: { in: [0, 0, 120] } }]}
  target={positionOf("title")} aperture={40}
  focusDistance={[{ at: 0, value: depthOf("title") }, { at: 3, value: depthOf("hero"), ease: "inOut" }]}
  shutter={180} />
<Camera id="close" start="4s" lens="85mm" position={[1200, 520, 1600]} focusDistance={1900} />
<Rect id="hero" z={-200} rotateY={30} … />
<Text id="caption" fixed … />
```

- Every attribute above is a Spec in `format.rs` (`CAMERA`, a new `NULL`, `parent` and `orient` in `PLACE`), checked
  with did-you-mean and ranges like every other element.
- `start`/`duration` on `<Camera>` take the same forms as on any layer (`"80f"`, seconds, beats).
- A camera keeps an `id`; edits from the timeline are written back by id through the source map.

### 9. The timeline

- **A camera is a row** with its own label colour and icon, its bar spanning `start` to `start + duration`, moved,
  trimmed and reordered like any layer. Dragging it above or below another camera changes which one wins; the bars of
  cameras that are not active at a time are drawn dimmed there, so who is filming when is visible at a glance.
- **Its values in two groups**, as After Effects folds them: 变换 (目标点, 位置, 旋转 X/Y, 滚转) and 镜头 (镜头, 景深:
  焦距离, 光圈; 快门). The lens shows mm, angle and px; the aperture shows px and f-stop.
- **Columns for every layer:** the in-depth switch (a cube, writing `fixed`), the motion blur switch, and the parent
  (a picker, with After Effects' pick whip as a drag onto another row).
- **Adding a camera** (新建 › 相机) adds a one-node camera at the playhead that frames the composition exactly as it is
  drawn now (lens from the composition's width at 50 mm), so adding one changes nothing until it moves.
- Every one of these is an operation in `ops/registry.ts` first (`add_camera`, `edit_elements` on the camera, `parent`
  as an element field), then the UI; agents get the same.

### 10. Camera tools on the preview

- **Orbit, pan and dolly**, as After Effects' camera tools: orbit turns the active camera about its target (two-node) or
  about the point of the scene under the cursor where the drag began (one-node; over nothing the camera sees, about the
  point on its view axis at the plane drawn at life size, `move_camera`'s default); pan moves it in its own x and y; dolly moves it along its view axis towards the
  cursor, by a share of its distance to what it frames (a drag across the whole frame quarters it), so a drag feels
  the same near or far and never passes through (revised 2026-12-16, after a check on a real GPU: a fixed pixels per
  point went through the scene on a small preview). One key cycles them (Shift+V; revised 2026-12-16: C stays 评论, the Studio's comment key); with the pointer,
  left drag orbits, middle drag pans, wheel or right drag dollies. In the Studio (revised 2026-12-16), with any camera
  tool on, a left drag does that tool; with Alt held, a middle drag pans and the wheel up or down dollies (its notches
  are one move, written when it rests). Without Alt the wheel and the middle button stay the preview's canvas (scroll,
  zoom, pan), which comes first; a right press keeps the preview's menu, so there is no right-drag dolly.
- **One drag at a time, and none left on** (2026-12-17, #1801). The held value has one camera entry, so a drag still
  on ends, written as drawn, before another begins (the middle button held while the left one presses). nsh tells
  only the view under the pointer that a button was let go, so a middle-button pan ends as the pointer leaves the
  frame, or on the next move over it without the button, rather than waiting for an up it may never hear. Checked by
  `formal/camera-gesture/CameraGesture.tla` (`pnpm verify:camera-gesture`): with no button down and the wheel at rest
  nothing is held, each drag writes once, and a write carries its own drag's camera and time.
- **One gesture has the frame, and each ends cleanly** (2026-12-18, #1801). Every gesture on the frame (a camera
  tool's left drag, the Alt pan, the Alt wheel's dolly, the transform box, a stroke, a marquee or a click) takes the
  frame from one arbiter per window (`studio/features/frame-gesture.ts`): taking it finishes the text being edited
  there, so its words are written before anything else is, and ends the gesture on, written as drawn, whichever tool
  is on now. Before another tab comes to the front the gesture on is written as drawn into the composition it began
  on and the text finished there; a tune is carried only into a load of the composition it was tuned on (a copy has
  the same ids). Escape lets the gesture on go, writing nothing, before it lets the pick go. A drag let go before its
  rig came writes the camera that rig read, by name, so a cut moved meanwhile (an undo, an agent, an MCP client) does
  not move another camera. Checked by `formal/frame-gesture/FrameGesture.tla` (`pnpm verify:frame-gesture`, a config
  per protection that must fail) and replayed at random against the real held-value table in
  `test/frame-gesture.test.ts`.
- **The point under the cursor is read from the stage** (2026-12-19, #1768). The engine's hit for a frame point, the
  one a click picks by (`engine/format/src/boxes.rs` `hit`), says for each thing drawn there where it stands in the
  space of the camera filming the composition: its point on the plane the element was drawn on (at its depth, or turned
  with it), from the frame point back through that plane's projective map, in the camera's container, the space
  `camera_rig` reads the pose in and `move_camera` takes `about` in. A fixed element, a line in depth and what is inside
  a composition with a camera of its own have none. `pointUnder` (`core/pick-under.ts`) takes the nearest thing a person
  sees there that has one, and the stage answers it as `point` (`preview-stage.ts` `pointAt`), so a handle that moves in
  depth can be grabbed the same way. The orbit asks it once per press; its answer belongs to that drag (the arbiter's
  number), is drawn only while that drag has the frame, and the orbit waits for it, so a drag never turns about one
  point and then another, and an answer that comes late, out of order or for a load no longer on never turns another
  drag (`formal/frame-gesture` AboutIsOwn). Over nothing, or with no answer in time, it turns about the default.
  Agents pass the same `about` to `move_camera`; there is no new operation. After Effects' choice of around the cursor,
  the scene or the point of interest is not offered yet.
- **Axis handles move an element in depth along X, Y or Z** (2026-12-19, #2000). After Effects' 3D layer gizmo, on the
  transform box rather than as a tool of its own: an element in depth picked alone shows three arrows from its anchor
  (X red, Y green, Z blue, the label colour tokens) along the axes of the space it is in, its container's, the one
  `camera_rig` reads a camera in. The engine says how it is seen with each box it measures (`boxes.rs` `Depth`, a
  box's `depth`): the camera filming's whole projection to the frame (or, where no camera films, the layer's own 50 mm
  lens), its anchor in that space, and where a step of its own x, y and z takes the anchor through the layers it
  follows (scale, depth stretch, turns, mirroring), so the arrows and the drag work in frame pixels for any camera,
  zoom, pan, clip, nesting or parent (`core/axis-handles.ts`). A press on an arrow's outer four fifths or tip takes it
  (the nearest, the last drawn on a tie, before the box's handles and body; where two run nearly the same way on the
  frame, as X and Z do with a camera looking along the X axis's plane, the one on top, Z, wins); the anchor itself
  stays the box's. The
  pointer is read back onto the axis through the camera, so the point pressed stays under the pointer's foot on the
  arrow, near or far. An axis within about 8.6° of the line of sight (pulling under 15% of the longest arrow) has no
  arrow, nor one that no change of the element's own values reaches (a zero depth stretch on the way); past the
  axis's vanishing point the drag keeps its last good place. The write is a change of the element's own x, y and z
  (`transform_elements { shift }`, only the components that move, keyed at the playhead when keyed, an expression or
  a link refused), the values an agent edits in the file and reads with `element_params`; one drag is one step of
  the history. Its geometry belongs to the press: arrows drawn from a load since replaced are not taken, and a cut
  moved during the drag does not change what it writes; the write is refused, writing nothing, when the element was
  changed since the press (an undo, an agent, another device). Escape, another tool or a lost pointer let it go as
  every gesture on the frame does. A camera and a null have no arrows (a null is moved by what follows it; a camera
  by the camera tools), nor does a flat layer or an element on a motion path. Checked by
  `formal/frame-gesture/AxisHandle.tla` (a config per protection that must fail) and walked at random against the
  engine in `test/axis-handles.test.ts`.
- **Rotation rings turn an element in depth about X, Y or Z; the axes are the world's or its own** (2026-12-19,
  #2000). After Effects' rotation tool rings and its world / local axis modes, on the same transform box: around the
  arrows, three rings (X red, Y green, Z blue) about the point the element turns about, its anchor pushed by `originZ`
  through what it follows. The tools menu of the preview chooses world or local axes (`axis-space.tsx`, kept between
  sessions, no tool of its own): world axes are the container's, as the arrows were; local ones are the element's
  own, turned by its own rotateX, rotateY and rotate and those of what it follows, mirrored where its scale or a
  parent's is negative (a parent's scale stretches but does not turn them). The engine says how a box is turned
  (`Depth.turn`: its own angles, the turn of what it follows, the point it turns about and its mirroring), and
  `core/axis-rings.ts` draws and reads the rings from it. Hit order: an arrow (outer four fifths or tip) first, then a
  ring's line, then the box; on a tie the last drawn. A ring seen within about 8.6° of edge on (its minor axis under
  15% of its major) is a line: decided at the press, a drag along it turns by its length over the ring's half width
  in radians, the ring's near side going with the hand; otherwise the point pressed on the ring is turned to where
  the pointer's line of sight meets the ring's plane. Shift turns by 15° (the transform box's turn step); about its
  own Z, the step lands its rotate on a multiple of 15°. A turn about any axis is read back as the rotateX, rotateY
  and rotate nearest the old ones (of the two readings, across ±180°; at the quarter turn about Y, the old rotate
  kept), so about its own Z only rotate changes. The readout beside the pointer (the hint's look) says the axis and
  how far, in degrees or pixels. The write is `transform_elements { rotate: { x, y, z } }` (degrees added to its
  rotateX, rotateY and rotate), only the angles that changed (to 4 places), keyed at the playhead when keyed, a link or
  an expression refused; a camera and a null are refused as for a move; one drag is one step of the history, Escape
  writes nothing, and the write is refused when the element was changed since the press. A switch of the axes during
  a drag leaves it as pressed: the axes, the ring's way of being read (round or a line) and the geometry are the
  press's. Checked by `formal/frame-gesture/AxisRotate.tla` and walked at random in `test/axis-handles.test.ts`.
- **They edit the document.** Each drag is one operation (`move_camera { camera, at, orbit | pan | dolly }`), held and
  committed as the transform box (TB35) does through the held-value state machine; on a camera with keyframes it sets
  a keyframe at the playhead, as any value does.
- **Viewpoints (#1769, _added 2026-12-19_).** The preview shows a depth space from the camera filming (摄像机, the
  default: what renders) or from a viewpoint of the Studio's: 前 (front, looking along −z), 左 (left, along +x), 顶 (top,
  down along +y, the frame's z going down the screen) or 自由 (free, After Effects' custom view), chosen in the
  preview's tools menu (`studio/features/viewpoint.ts`, `viewpoint-view.tsx`; the geometry is `core/viewpoint.ts`). A
  chip in the header names the viewpoint on and goes back to the camera. A viewpoint is **a mode of the one preview**:
  the same canvas, the same stage, the same frame rect; and **it is not the document's**: kept per window and per
  composition (each tab its own, as it was left when chosen again; chosen again while on, it is framed anew), never in a
  project file, never in a render, never seen by another device. The output camera stays the document's Camera layers.
  - _Drawn by the engine._ The stage sets a viewpoint on the composition it shows (`Comp::viewpoint`,
    `engine/format/src/format/viewpoint.rs`, the protocol's `viewpoint`): it stands in for the camera filming the root
    in `sampled`, so drawing, boxes, hits and the depth the axis handles read all see from it, through the same depth
    projection (`Cam`), on the same nsh-gpu device and stage; renders never set it. Front, left and top are
    near-orthographic: a long lens sixty frame widths away. A layer kept flat (`threeD={false}`) is left out, as After
    Effects leaves 2D layers out of its 3D views: it is drawn by no camera. Each viewpoint set is numbered; the stage
    says the number back with each answer, time and the boxes it follows, so boxes measured from another are never
    taken for this one's (axis handles, `axis-gizmo.tsx`).
  - _Every camera, its frustum and its path._ Over the frame in a viewpoint, each Camera layer is drawn as its frustum
    at the playhead (its eye, and the frame it films on the plane it draws at life size, by its lens, zoom, roll and the
    composition's size: `frustumOf`) and the path its eye travels over the composition's time; the camera filming at
    the playhead in the primary colour, the others muted. The stage answers `cameraPoses { frames }` (each camera's eye,
    axes, lens, zoom and roll, and which films, from the same `camera()` the drawing uses). **Sampling**: every frame
    up to 240, else 240 evenly spaced with the last (`pathFrames`), so a long film costs no more. **Caching and
    invalidation**: the paths are asked once per composition and load of the stage (`drawnRevision`: an edit, an undo,
    an agent's write reloads), the frustums once per frame the playhead stands on and load; the last answer stays
    drawn until the next comes. Moving the viewpoint asks nothing: the overlay is projected in the Studio (a few
    hundred points a camera), so nothing is worked out in full each frame. A value held and not yet written (a drag of
    a camera's value) is drawn by the stage at once; its path follows when it is written.
  - _Navigation never writes._ With a viewpoint on, the camera tools (环绕 / 平移 / 推拉, Alt + wheel, Alt + middle
    button) move the viewpoint instead (`moveView`): an orbit about the point under the press (#1768's `pointAt`, read
    from the viewpoint), a pan by the frame's pixels, a dolly (in front, left and top a zoom). Turning a front, left or
    top view makes it the free one, standing a frame and a half back. Nothing is read from the camera, nothing written:
    no `move_camera`. Escape puts the viewpoint back as pressed. With the camera filming, the tools are as before.
  - _Editing in a viewpoint writes the document._ The axis handles, rotation rings and transform box work as with the
    camera, their geometry measured from the viewpoint (the boxes the stage measured from it), and write as before
    (`transform_elements`), undone in one step.
  - _A view switched mid-gesture._ Choosing a viewpoint ends the gesture on the frame first, written as drawn where it
    began, as a tab switch does (`frameOwner().leave`). Checked by `formal/frame-gesture/Viewpoint.tla`
    (DragInOneView, NavNeverWrites, AxisSeenAsShown, EscRestores) and walked at random in `test/viewpoint-monkey.test.ts`.
  - _With the canvas (#1760)._ The canvas's zoom and pan are 2D, of the picture: they apply over whatever the frame rect
    shows, camera or viewpoint, and are kept as they are when the viewpoint changes. A viewpoint's own dolly and pan
    move the eye in 3D. The two compose: zoom the canvas to look closely at a top view's corner, dolly the viewpoint to
    change what it frames.
  - _Why not a split, nor another panel._ A split of the same canvas (two viewpoints side by side) halves each and needs
    a second engine view drawing the same load with its own hit, boxes and gesture owner; another panel adds a second
    stage to keep in step (load, time, held values) and a second place a gesture can be on. One preview in one mode
    keeps one stage, one owner, one set of boxes; switching is one click or keystroke. A split remains possible later
    as two frame rects of the same canvas; it is not built.
  - _Agents and MCP._ No tool is added: `camera_rig { cuts: true, at }` reads each camera's world eye, forward, right,
    down and roll and its lens and zoom (right and down added for this), which is all the overlay draws, so an agent
    can say where each camera stands and what it films at any time. A look "from a viewpoint" is not added: what an
    agent needs to see is what renders (the camera's picture); the frustum and the path are numbers it reads already.
- **Boxes follow the camera that films.** The transform box's `PreviewBox.parent` (`core/preview-boxes.ts`, TB35) maps
  an element's x and y to frame pixels through the camera's projection at the element's depth; with camera layers,
  `boxes(t, ids)` takes it from the camera active at t, and moves on the preview are worked out in that space.
- **对准所选** points the active camera at the selected elements (After Effects' Look at Selected Layers), as one
  operation.

## Glossary (added on acceptance)

- **Camera** gains: a layer with its own start and end; several in one composition, the topmost live one films.
- **Target** (After Effects' point of interest) is added; _Avoid_: point of interest, aim.
- **Parent** is added (transform only); **Card** changes its _Avoid_ to say how it differs from a parent.
- **Null** is added (a layer never drawn: a transform to parent to, and controls); _Avoid_: dummy, empty, controller.
- **Control** is added (a declared parameter on an element that others read with `prop`); _Avoid_: slider (one kind of
  control), effect.
- **Depth space**'s _Avoid_ keeps "3D layer" as a term; the switch is "in depth" / "flat" (在景深中 / 平面) in text,
  shown as a cube in the timeline.

## A/B before adopting

Each borrowed rule is drawn both ways from the same project and compared side by side before it is adopted:

| Borrowed from After Effects                      | A (today)                   | B (proposed)                            | Project and frames                                   |
| ------------------------------------------------ | --------------------------- | --------------------------------------- | ---------------------------------------------------- |
| planes in real perspective under a turned camera | elements facing the camera  | planes seen at an angle                 | moga-promo's depth shots with a 10° camera pan added |
| depth runs ended by a flat layer                 | fixed drawn over everything | composited where it stands              | a caption under a card that flies past it            |
| focus distance along the view axis               | focus on a z plane          | focus by distance                       | a pull from title to hero with the camera turned     |
| depth of field from depth along the view axis    | from z                      | from view depth                         | the same pull, aperture 40                           |
| shutter on the composition, not the camera       | camera's `shutter`          | composition's shutter, the layer switch | a whip pan across a cut between two cameras          |
| `lens="50mm"` from a 36 mm film                  | px only                     | mm accepted                             | none: checked by numbers against After Effects       |

The last row's shutter question is open: After Effects keeps the shutter angle in Composition Settings, so a cut
between cameras cannot change it. Today MOGA keeps it on the camera. The A/B decides.

## Implementation tasks

Each task names who builds it and what it waits on. Tasks 1, 3 and 4 change no pixel of an existing document; task 2
changes pixels only where a camera turns (which no existing document does) or a flat layer sits between layers in
depth (lint first, then `meta.render`).

| #   | Task                                                                                                                                                                                         | Who (thread)      | Waits on       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | -------------- |
| 1   | Camera time ranges: `start`/`duration` on `<Camera>`, the topmost live camera per container, `cam_prev` from the same camera across a cut; engine tests at a cut                             | wgpu engine       | none           |
| 2   | Camera rotation and `target` (point and `"@id"`), `orient="path"`; layers in depth as planes through one view-projection (the warp groups use today); depth runs; the A/Bs of rows 1–4       | wgpu engine       | 1              |
| 3   | Format: `<Null>`, `parent` (chains, cycle errors), `lens="…mm"`, `focusDistance`, `orient`, `controls` (declared as a component's params), lint for each                                     | wgpu engine       | none           |
| 4   | 3D spatial paths: `eval::path` generic over 2 or 3 components, `position`/`target` `[x, y, z]`, `position-and-xy` extended to z                                                              | time evaluation   | none           |
| 5   | Converter: a camera's authored keys and eases instead of a key per frame; old `focus` as `focusDistance` with live keys, old `x`/`y`/`z` as the eye; old `camera` fields as one camera layer | time evaluation   | 4              |
| 6   | `prop()` reads of controls, `depthOf`/`positionOf`, and live keys (a key whose value is a measure), with cache keys that carry them                                                          | wgpu engine       | tier 2 of 1085 |
| 7   | Operations: `add_camera`, `move_camera` (orbit, pan, dolly), `look_at`, `parent` as an element field, `add_null`, `link_value`; the monkey test adds, moves and parents them                 | camera (this one) | 1, 3           |
| 8   | Studio timeline: camera and null rows, dimmed bars where a camera is not filming, the in-depth, motion blur and parent columns, 变换 / 镜头 / 控件 groups                                    | timeline          | 7              |
| 9   | Studio preview: orbit, pan and dolly through the held value (TB35), boxes from the camera active at t, the free view with the frustum and the 3D path (TB36), point controls as handles      | timeline          | 2, 4, 7        |
| 10  | Shutter on the camera or the composition: the A/B (row 5), then the move if B wins                                                                                                           | wgpu engine       | 1              |

## Progress

As of 2026-12-16 (issues 1637 and 1639):

- **Built.** Tasks 1, 3 (`<Null>`, `parent`, `lens="…mm"`, `focusDistance`), 4, 5 and 6 (PRs 1114, 1116, 1118, 1129,
  1130); task 2's turned and aimed camera (PR 1122) and **any layer's own `rotateX` / `rotateY`** in depth (PLACE: under
  a perspective camera, turned or not, it is laid down through the plane its turned axes span, `Cam::plane_through`).
  Task 7's `add_camera`, `add_null` and `set_parent` (kept where it is, as After Effects' pick whip, when it and its
  parents are plain numbers) in `ops/registry/tsx-camera.ts`; task 8's camera and null rows with their icons, the 3D
  switch (writing `fixed`) and the parent picker (`studio/features/timeline-depth.tsx`); a layer's tab shows its
  transform in 3D under a camera (x, y, z, rotation X, Y and Z) and a camera's lens values
  (`studio/features/tsx-transform-3d.ts`). Task 7's `move_camera` (orbit about a point or the target, pan along the
  frame's own axes with its roll, dolly short of a target) and `look_at` (issue 1639), in
  `ops/registry/tsx-camera-moves.ts` with the geometry in `core/camera-moves.ts`, worked out through the parent chain
  and keyed at the moment when a value has keyframes. Task 9's camera tools on the preview (`studio/features/camera-tool.tsx`):
  选择 / 环绕 / 平移 / 推拉 in the preview's header on a composition with a camera, Shift+V stepping through them, a drag
  drawn through the held value (`held-camera.ts`, the rig read once with `camera_rig`) and written as one
  `move_camera`, and 摄像机对准所选 in the frame's menu; with a tool on and Alt held, a middle-button drag pans
  and the wheel dollies, held and written once.
- **Parent space (#1640).** Transform a local offset by uniform scale and additional Z stretch, then rotate
  about Z, Y and X, then translate. Repeat from nearest parent outward. Rotate the layer plane and a free
  camera's axes without stretching directions. An explicit target stays in container coordinates. For a
  static reparent, apply the inverse chain in reverse order. A zero scale has no inverse. For animated
  parents use `keep: false` to retain local keys or parent before adding keys. Studio and operations use
  `core/parent-space.ts`. Its projection tests compare against the format engine.
- **Camera cuts (#1746, #1642).** Use `camera_rig {composition, cuts: true, at}` for the composition's
  Camera layers, in source order. Pass `at` in seconds, rounded to the nearest frame. Add `camera` to inspect one without changing which one films.
  `start` and `duration` are seconds. The authored `span`, its `effective` intervals and the composition's
  `gaps` are half-open frame ranges. `local` samples the layer at the requested frame, with lens in pixels.
  `world` gives its eye, direction and roll after parenting. Read the TSX file for authored keys.
  The format engine's filming predicate selects the last enabled camera at each cut. The timeline uses those same
  intervals for dimming and cut jumps. Select a dimmed clip to edit that layer in the preview tab. Moving it up
  or down changes source order. The motion blur column preserves the authored shutter or blur angle with
  `motionBlurOff`. An initial press with no angle sets 180 degrees. The preview tab groups transform and lens
  properties. Alternate units edit literal values only, keeping expressions and animated tracks intact.
- **Axis handles (#2000).** Moving an element in depth along X, Y or Z on the preview and turning it about them with
  rotation rings, in the world's axes or its own (section 10).
- **Viewpoints (#1769).** Front, left, top and free viewpoints of the preview, every camera's frustum and path drawn
  over them; the camera tools move a viewpoint without writing (section 10).
- **Not yet.** Rotation about X or Y without a camera. A split of the canvas into two viewpoints, a camera's path
  edited by its handles in a viewpoint, and the shutter A/B comparison (task 10) remain open.

## Sources

- After Effects, [Cameras, lights, and points of interest](https://helpx.adobe.com/after-effects/desktop/work-with-layers/camera-layer/cameras-lights-points-interest.html):
  zoom, focal length, film size, angle of view, aperture and f-stop, blur level, focus distance.
- Camera tool names across versions (Orbit, Pan Under Cursor, Dolly): [Adobe Community](https://community.adobe.com/t5/after-effects/unified-camera-tool-not-appearing/td-p/11555734).

## Explicit layer depth

A placed picture has three authored states (#1748, #1644). With no `threeD` attribute, keep the saved
`fixed` and camera rules, including groups with a local perspective. Opening or scrubbing never migrates
a document. The cube writes only `threeD`. An explicit switch takes precedence over legacy `fixed`,
so one undo can restore the exact prior state.

- `threeD={false}` draws on the frame. Keep Z, `originZ`, X/Y rotations and depth scale in the file,
  with their keys, expressions and references. The planar rotation remains `rotate`.
- `threeD={true}` exposes the same `rotate` as Z, plus X and Y. If no Camera films this frame, use
  a virtual 50 mm lens on a 36 mm gate, centred in the container, with Z zero at life size. A live
  Camera wins, including a deliberately flat camera. The virtual lens belongs to this layer alone.
  It creates no Camera, history entry or cut. Legacy siblings keep their projection.
- `originZ` offsets the rotation pivot in pixels towards the viewer. The plane translation is
  `pivot − rotation(pivot)`, carried by the parent chain. The display list drives picking and bounds too.
- Read `element_params` at element-relative `t` for a top-level layer's mode, projection and inactive axes.
  Use `camera_rig` for the actual Camera layers. A gap and a default projection can coexist.

Run `pnpm verify:layer-depth`, `node scripts/tests.ts fast test/tsx-depth-monkey.test.ts` and
`node scripts/test-kiko.ts --depth` on macOS. The last reopens the project after a timeline switch, undo,
redo and a switch in the layer tab during the gap.
