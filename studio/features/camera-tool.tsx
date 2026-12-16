// The preview's camera tools (docs/decisions/camera.md §10; issue 1639), as After Effects' orbit, pan and dolly: on a
// composition with a camera, the preview header has 选择 / 环绕 / 平移 / 推拉, and Shift+V steps through them (C stays
// 评论). With one of the three on, a drag on the frame moves the camera filming at the playhead: left and right turns it
// round the plane drawn at life size (or round its target), up and down over it; a pan drags the scene under the
// pointer; a dolly moves it forward as the pointer goes up or right. The camera's rig is read once per drag
// (camera_rig); while the drag is held the stage draws the camera moved (tuned, not written), and letting go writes one
// move_camera, one undo, through the held-value state machine as the transform box does (held-camera.ts). The
// geometry is core/camera-moves.ts, the same the operation uses, so what is drawn is what is written.
import { signal, untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Move } from '../../core/camera-moves.ts';
import { op } from '../api';
import { here } from '../scope';
import { playhead, refresh, tell, timelineComposition } from '../store';
import type { Point } from '../ui/spot';
import { Segmented } from '../ui/tabs';
import { DRAG_SLOP } from './double-press';
import { cancelCamera, dropCamera, holdCamera, type CameraDrag, type Rigged } from './held-camera';
import { rows } from './timeline-rows';

export type CameraToolName = 'select' | 'orbit' | 'pan' | 'dolly';
const TOOLS: CameraToolName[] = ['select', 'orbit', 'pan', 'dolly'];
export const cameraTool = signal<CameraToolName>('select');

/** Degrees an orbit turns for each screen point the pointer moves, as After Effects' orbit feels. */
const TURN_PER_POINT = 0.3;
/** Frame pixels a dolly moves for each frame pixel the pointer moves. */
const DOLLY_PER_PIXEL = 2;

/** Whether the composition shown has a camera: its tools show only then. */
export const hasCamera = () => !!rows()?.rows.some((r) => r.tsx?.tag === 'Camera');

/** The next tool (Shift+V), round to select; nothing without a camera. */
export function nextCameraTool() {
  if (!untracked(hasCamera)) return;
  cameraTool.set(TOOLS[(TOOLS.indexOf(untracked(cameraTool)) + 1) % TOOLS.length]!);
}

/** The tools, in the preview header while the composition shown has a camera. */
export function CameraTools() {
  return (
    <If when={hasCamera()}>
      <Segmented
        value={cameraTool()}
        items={[
          { value: 'select', label: tr('preview.camera_select'), icon: 'mouse-pointer-2' },
          { value: 'orbit', label: tr('preview.camera_orbit'), icon: 'rotate-3d' },
          { value: 'pan', label: tr('preview.camera_pan'), icon: 'hand' },
          { value: 'dolly', label: tr('preview.camera_dolly'), icon: 'move-3d' },
        ]}
        onChange={(v) => cameraTool.set(v)}
        testID="camera-tool"
      />
    </If>
  );
}

let drag: CameraDrag | null = null;

/** The move a drag from `d.from` to (x, y) screen points makes with `d.tool`. */
function moveOf(d: CameraDrag, x: number, y: number): Move {
  const [dx, dy] = [x - d.from[0], y - d.from[1]];
  if (d.tool === 'orbit') return { orbit: { x: -dx * TURN_PER_POINT, y: -dy * TURN_PER_POINT } };
  // the scene follows the pointer on the plane drawn at life size, so the camera goes the other way
  if (d.tool === 'pan') return { pan: { x: -dx / d.k, y: -dy / d.k } };
  return { dolly: ((dx - dy) / d.k) * DOLLY_PER_PIXEL };
}

/** A press on the frame (k: screen points per frame pixel): whether a camera tool takes it. */
export function cameraPress(e: Point, k: number): boolean {
  const tool = untracked(cameraTool);
  const name = untracked(timelineComposition);
  if (tool === 'select' || !name || !untracked(hasCamera)) return false;
  const at = +Math.max(0, untracked(playhead)).toFixed(4);
  const d: CameraDrag = { composition: name, at, from: [e.locationX, e.locationY], k, tool, rig: null, move: null };
  drag = d;
  const w = here();
  op<Rigged>('camera_rig', { composition: name, at }, w).then(
    (r) =>
      w.run(() => {
        d.rig = r;
        // moved before it came: drawn now
        if (drag === d && d.move) holdCamera(d, d.move);
      }),
    (err: unknown) => w.run(() => (drag === d && (drag = null), tell(String((err as Error)?.message ?? err)))),
  );
  return true;
}

/** The pointer moved: once past the slop, the camera is drawn moved. Whether a camera tool has the drag. */
export function cameraMove(e: Point): boolean {
  const d = drag;
  if (!d) return false;
  if (!d.move && Math.hypot(e.locationX - d.from[0], e.locationY - d.from[1]) < DRAG_SLOP) return true;
  d.move = moveOf(d, e.locationX, e.locationY);
  if (d.rig) holdCamera(d, d.move);
  return true;
}

/** Let go: the move written, one change. Whether a camera tool had the drag. */
export function cameraRelease(): boolean {
  const d = drag;
  drag = null;
  if (!d) return false;
  if (d.move && d.rig) void dropCamera();
  // let go before the rig was read: nothing was drawn, and the camera filming then is moved as the drag said
  else if (d.move) {
    const w = here();
    op('move_camera', { composition: d.composition, at: d.at, ...d.move }, w).then(
      () => void w.run(refresh),
      (e: unknown) => w.run(() => tell(String((e as Error)?.message ?? e))),
    );
  }
  return true;
}

export function cameraCancel() {
  const d = drag;
  drag = null;
  if (d?.move && d.rig) cancelCamera();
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
    w.run(() => tell(String((e as Error)?.message ?? e)));
  }
}
