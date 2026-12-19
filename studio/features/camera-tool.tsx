// The preview's camera tools (docs/decisions/camera.md §10; issue 1639), as After Effects' orbit, pan and dolly: on a
// composition with a camera, the preview header has 选择 / 环绕 / 平移 / 推拉, and Shift+V steps through them (C stays
// 评论). With one of the three on, a drag on the frame moves the camera filming at the playhead: left and right turns it
// round the point of the scene under the pointer where it pressed (#1768: asked of the stage once per press, by the hit a
// click picks by; the plane drawn at life size when nothing is there; its target for a two-node camera), up and down
// over it; a pan drags the scene under the
// pointer; a dolly moves it forward as the pointer goes up or right, by a share of how far it stands from what it frames,
// so it never passes through. With any of them on and Alt held, a middle-button drag pans and the wheel dollies, as
// After Effects' unified camera tool; without Alt the wheel and the middle button stay the preview's canvas (a right
// press keeps the preview's menu). The camera's rig is read once per drag
// (camera_rig); while the drag is held the stage draws the camera moved (tuned, not written), and letting go writes one
// move_camera, one undo, through the held-value state machine as the transform box does (held-camera.ts). The
// geometry is core/camera-moves.ts, the same the operation uses, so what is drawn is what is written. With a viewpoint
// on (#1769, viewpoint.ts), the same drags move the viewpoint instead (core/viewpoint.ts moveView: an orbit about the
// point under the press, a pan, a dolly or, in a front, left or top view, a zoom), drawn at once and written nowhere:
// the camera is not read and move_camera is never called; Escape puts the viewpoint back as pressed.
import { untracked, type MouseEvent, type WheelEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { dollyBy, type Move } from '../../core/camera-moves.ts';
import type { Point3 } from '../../core/pick-under.ts';
import { op } from '../api';
import { pointAt } from './point-under';

import { ShapeMenu } from './shape-menu';
import { canDraw, finishPen } from './pen-tool';
import { cameraTool, leaveHand, pickTool, setPickTool, type CameraToolName } from './preview-pick';
import { here } from '../scope';
import { playhead, refresh, tell, timelineComposition } from '../store';
import type { Point } from '../ui/spot';
import { Segmented } from '../ui/tabs';
import { DRAG_SLOP } from './double-press';
import { LINE } from './wheel-scrub';
import { cancelCamera, dropCamera, holdCamera, type CameraDrag, type Rigged } from './held-camera';
import { rows } from './timeline-rows';
import { errorWords } from './error-words';
import { frameOwner, inThisWindow } from './frame-owner';
import { cancelViewDrag, moveViewDrag, viewDragOf } from './viewpoint';
import type { ViewMove } from '../../core/viewpoint.ts';

export { cameraTool, type CameraToolName } from './preview-pick';
const TOOLS: CameraToolName[] = ['select', 'orbit', 'pan', 'dolly'];

export function selectTool(tool: CameraToolName | 'pen' | 'hand' | 'shape') {
  if ((tool === 'pen' || tool === 'shape') && !canDraw()) return;
  if (tool !== 'pen' || cameraTool() === 'shape') finishPen();
  if (tool === 'hand') {
    cameraTool.set('select');
    setPickTool('hand');
    return;
  }
  leaveHand();
  cameraTool.set(tool);
}

/** Degrees an orbit turns for each screen point the pointer moves, as After Effects' orbit feels. */
const TURN_PER_POINT = 0.3;
/** Halvings of the distance to what the camera frames for a drag across the whole frame (dollyBy). */
const DOLLY_PER_FRAME = 2;

/** Whether the composition shown has a camera: its tools show only then. A track composition never has them: it is
 * fixed 2D, a camera being a layer composition's (the compiler's `track/compositing`). */
export const hasCamera = () => rows()?.layout !== 'tracks' && !!rows()?.rows.some((r) => r.tsx?.tag === 'Camera');

/** The next tool (Shift+V), round to select; nothing without a camera. */
export function nextCameraTool() {
  if (!untracked(hasCamera)) return;
  const tool = untracked(cameraTool);
  selectTool(TOOLS[(TOOLS.indexOf(tool === 'pen' || tool === 'shape' ? 'select' : tool) + 1) % TOOLS.length]!);
}

/** The tools, in the preview header while the composition shown has a camera. */
export function CameraTools(props: { on: boolean; camera?: boolean; compact?: boolean }) {
  return (
    <If when={props.camera ? hasCamera() : props.on}>
      <Segmented<CameraToolName | 'pen' | 'hand' | 'shape'>
        compact={props.compact}
        value={pickTool() === 'hand' ? 'hand' : cameraTool()}
        items={[
          { value: 'select', label: tr('preview.camera_select') + ' (V)', icon: 'mouse-pointer-2' },
          ...(!props.camera ? [{ value: 'hand', label: tr('preview.tool_hand'), icon: 'hand' } as const] : []),
          ...(!props.camera && props.on && canDraw() ? [{ value: 'pen', label: tr('preview.pen') + ' (G)', icon: 'pen-tool' } as const] : []),
          ...(props.camera && hasCamera()
            ? ([
                { value: 'orbit', label: tr('preview.camera_orbit'), icon: 'rotate-3d' },
                { value: 'pan', label: tr('preview.camera_pan'), icon: 'hand' },
                { value: 'dolly', label: tr('preview.camera_dolly'), icon: 'move-3d' },
              ] as const)
            : []),
        ]}
        onChange={selectTool}
        testID={props.camera ? 'camera-motion' : 'camera-tool'}
      >
        <If when={!props.camera && props.on && canDraw()}>
          <ShapeMenu compact={props.compact} selected={cameraTool() === 'shape' && pickTool() !== 'hand'} onSelect={() => selectTool('shape')} />
        </If>
      </Segmented>
    </If>
  );
}

let drag: CameraDrag | null = null;
/** What holds the drag on now: the left button (the responder), the middle button with Alt, or the wheel. */
type Hand = 'left' | 'middle' | 'wheel';
let hand: Hand | null = null;
/** The drag's number with the frame's arbiter (frame-owner.ts): it has the frame while that is its own. */
let owns = 0;

/** The rig each drag is reading, for a drag let go before it came. */
const rigs = new WeakMap<CameraDrag, Promise<Rigged>>();
/** The point each orbit is asking about, for a drag let go before it came. */
const abouts = new WeakMap<CameraDrag, Promise<Point3 | null>>();

/** The move the drag to `d.to` makes with `d.tool` on the camera as `r` stands. */
function moveOf(d: CameraDrag, r: Rigged, [x, y]: [number, number]): Move {
  const [dx, dy] = [x - d.from[0], y - d.from[1]];
  if (d.tool === 'orbit') {
    // about the scene under the press; a two-node camera turns about its target whatever it is given
    const about = d.about !== 'asking' && !r.pose.target ? d.about : null;
    return { orbit: { x: -dx * TURN_PER_POINT, y: -dy * TURN_PER_POINT }, ...(about ? { about } : {}) };
  }
  // the scene follows the pointer on the plane drawn at life size, so the camera goes the other way
  if (d.tool === 'pan') return { pan: { x: -dx / d.k, y: -dy / d.k } };
  return { dolly: dollyBy(r, ((dx - dy) / d.width) * DOLLY_PER_FRAME) };
}

/** A viewpoint's move by the drag to `to`: as the camera's, but in the viewpoint's own terms. */
function viewMoveOf(d: CameraDrag, [x, y]: [number, number]): ViewMove {
  const [dx, dy] = [x - d.from[0], y - d.from[1]];
  if (d.tool === 'orbit') return { orbit: { x: -dx * TURN_PER_POINT, y: -dy * TURN_PER_POINT }, about: d.about === 'asking' ? null : d.about };
  if (d.tool === 'pan') return { pan: { x: -dx / d.k, y: -dy / d.k } };
  return { dolly: ((dx - dy) / d.width) * DOLLY_PER_FRAME };
}

/** The drag drawn as it stands, once the rig is read. */
function draw(d: CameraDrag) {
  if (d.view) {
    // a viewpoint moves at once, about the point under the press once the stage has said it
    if (d.to && d.about !== 'asking') moveViewDrag(d.view, viewMoveOf(d, d.to));
    return;
  }
  // an orbit waits for its point too, so it never turns about one point and then jumps to another
  if (!d.rig || !d.to || d.about === 'asking' || d.rig.orient === 'path') return;
  d.move = moveOf(d, d.rig, d.to);
  holdCamera(d, d.move);
}

/** A camera tool's drag begun at `from` (screen points), with `tool`; null when no camera tool is on. */
function begin(tool: CameraDrag['tool'], by: Hand, from: [number, number], k: number, width: number): CameraDrag | null {
  const name = untracked(timelineComposition);
  if (untracked(cameraTool) === 'pen' || untracked(cameraTool) === 'shape' || untracked(cameraTool) === 'select' || !name || !untracked(hasCamera)) return null;
  // the frame taken (frame-gesture.ts): the text being edited finishes, and a gesture still on ends, written as drawn,
  // whatever it is (the middle button held while the left one presses; a transform box's drag with the tool switched
  // since): the held value has one camera entry, and a new drag holding it while the old one does would write the old
  // drag's camera and time with the new drag's move (formal/camera-gesture HeldIsDrag, formal/frame-gesture)
  const at = +Math.max(0, untracked(playhead)).toFixed(4);
  const orbits = tool === 'orbit' && by === 'left';
  const d: CameraDrag = { composition: name, at, from, k, width, to: null, tool, rig: null, about: orbits ? 'asking' : null, move: null };
  const n = frameOwner().take(
    by === 'wheel' ? 'wheel' : by === 'middle' ? 'pan' : 'camera',
    inThisWindow((how) => {
      if (drag !== d) return;
      if (how === 'commit') cameraRelease();
      else cameraCancel();
    }),
  );
  drag = d;
  hand = by;
  owns = n;
  const w = here();
  const view = viewDragOf();
  if (view) d.view = view;
  if (orbits) {
    // the scene under the press, asked once (#1768): its answer is this drag's, and draws only while this drag has the
    // frame, so one that comes late or after another's never turns another drag (formal/frame-gesture AboutIsOwn)
    const asked = pointAt(from[0] / k, from[1] / k, at).catch(() => null);
    abouts.set(d, asked);
    void asked.then((p) =>
      w.run(() => {
        d.about = p;
        if (drag === d && frameOwner().mine(n)) draw(d);
      }),
    );
  }
  // a viewpoint's drag reads no camera (formal/frame-gesture/Viewpoint.tla NavNeverWrites)
  if (view) return d;
  const rig = op<Rigged>('camera_rig', { composition: name, at }, w);
  rigs.set(d, rig);
  rig.then(
    (r) =>
      w.run(() => {
        d.rig = r;
        // moved before it came: drawn now
        if (drag === d) draw(d);
      }),
    (err: unknown) =>
      w.run(() => {
        if (drag === d) over();
        tell(errorWords(err));
      }),
  );
  return d;
}

/** A press on the frame (k: screen points per frame pixel; width: the frame's on screen): whether a camera tool takes
 * it. */
export function cameraPress(e: Point, k: number, width: number): boolean {
  wheelDone();
  const tool = untracked(cameraTool);
  return tool !== 'pen' && tool !== 'shape' && !!begin(tool, 'left', [e.locationX, e.locationY], k, width);
}

/** The mouse moved over the frame: with a camera tool on, a middle-button drag begun with Alt held pans, whichever
 * tool it is; without Alt the middle button stays the preview's canvas. Whether it took the move (then the frame's
 * zoom does not). */
export function cameraMiddle(e: MouseEvent, k: number, width: number): boolean {
  if (e.pressedButton !== 'middle') {
    // the middle button was let go where the frame did not hear it: the pan ends here, as drawn
    if (hand === 'middle') cameraRelease();
    return false;
  }
  if (!drag) {
    if (!e.modifiers.alt) return false;
    wheelDone();
    return !!begin('pan', 'middle', [e.position.x, e.position.y], k, width);
  }
  if (hand !== 'middle') return false;
  drag.to = [e.position.x, e.position.y];
  draw(drag);
  return true;
}

/** A button let go over the frame: a middle-button pan written. */
export const cameraMiddleUp = (e: MouseEvent) => e.button === 'middle' && hand === 'middle' && cameraRelease();

/** The pointer left the frame: a middle-button pan ends, as drawn. nsh tells only the view under the pointer that a
 * button was let go (onMouseUp), so a pan let go away from the frame would stay held, the camera drawn moved with no
 * hand on it (formal/camera-gesture, NothingLeftHeld). */
export const cameraLeave = () => void (hand === 'middle' && cameraRelease());

/** How long the wheel rests before its dolly is written, ms. */
const WHEEL_REST_MS = 300;
let wheelRest: ReturnType<typeof setTimeout> | undefined;
/** The wheel's dolly written now, if one is held. */
function wheelDone() {
  if (wheelRest === undefined) return;
  clearTimeout(wheelRest);
  wheelRest = undefined;
  cameraRelease();
}

/** A wheel over the frame: with a camera tool on and Alt held, turned up or down it dollies, up going in, by as much
 * as a drag up the frame by as many points. Without Alt the wheel stays the preview's (time, zoom). The wheel's notches
 * are one move, written once the wheel rests. Whether it took the wheel. */
export function cameraWheel(e: WheelEvent, k: number, width: number): boolean {
  const m = e.modifiers;
  if (!m.alt || m.shift || m.control || m.platform || Math.abs(e.delta.x) > Math.abs(e.delta.y)) return false;
  const points = e.delta.y * (e.deltaMode === 'lines' ? LINE : 1);
  if (wheelRest === undefined && (drag || !begin('dolly', 'wheel', [0, 0], k, width))) return false;
  clearTimeout(wheelRest);
  wheelRest = setTimeout(wheelDone, WHEEL_REST_MS);
  const d = drag!;
  // a wheel turned down is a drag down: the camera backs away
  d.to = [0, (d.to?.[1] ?? 0) + points];
  draw(d);
  return true;
}

/** The pointer moved: once past the slop, the camera is drawn moved. Whether a camera tool has the drag. */
export function cameraMove(e: Point): boolean {
  const d = drag;
  if (!d) return false;
  if (!d.to && Math.hypot(e.locationX - d.from[0], e.locationY - d.from[1]) < DRAG_SLOP) return true;
  d.to = [e.locationX, e.locationY];
  draw(d);
  return true;
}

/** The wheel's rest no longer awaited: its dolly is ended now, by a release or a cancel. */
function stopWheel() {
  clearTimeout(wheelRest);
  wheelRest = undefined;
}

/** The drag is over: the frame is free again. */
function over() {
  drag = null;
  hand = null;
  stopWheel();
  frameOwner().done(owns);
}

/** Let go: the move written, one change. Whether a camera tool had the drag. */
export function cameraRelease(): boolean {
  const d = drag;
  if (!d) return false;
  over();
  // a viewpoint stays where the drag left it: nothing to write
  if (d.view) return true;
  if (d.move) void dropCamera();
  // let go before the rig was read: nothing was drawn, and the camera filming then is moved as the drag said
  else if (d.to) {
    const [w, to] = [here(), d.to];
    Promise.all([rigs.get(d)!, abouts.get(d) ?? null])
      .then(([r, about]) => {
        if (r.orient === 'path') throw new Error(tr('timeline.camera_path_edit'));
        // the camera the rig read, by name: whichever films at d.at when the write lands may be another by then (an
        // undo, an agent or an MCP client moved a cut meanwhile; formal/frame-gesture NamedCamera), about this drag's
        // own point
        return op('move_camera', { composition: d.composition, camera: r.camera, at: d.at, ...moveOf({ ...d, about }, r, to) }, w);
      })
      .then(
        () => void w.run(refresh),
        (e: unknown) => w.run(() => tell(errorWords(e))),
      );
  }
  return true;
}

/** The drag let go without writing (the responder taken away, Escape): the camera stays where it was. */
export function cameraCancel() {
  const d = drag;
  if (!d) return;
  over();
  if (d.view) return cancelViewDrag(d.view);
  if (d.move) cancelCamera();
}

/** 摄像机对准所选: the camera filming at the playhead aims at the picked layers, one change (look_at). */
export async function lookAtPicked(layers: string[]) {
  const name = untracked(timelineComposition);
  if (!name || !layers.length) return;
  const w = here();
  try {
    await op('look_at', { composition: name, at: +Math.max(0, untracked(playhead)).toFixed(4), elements: layers }, w);
    await w.run(refresh);
  } catch (e) {
    w.run(() => tell(errorWords(e)));
  }
}
