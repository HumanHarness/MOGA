// The camera tool's drag on the frame (camera-tool.tsx): the `camera` adapter of held-value.ts. While it is dragged the
// stage draws the camera moved (tuned, not written), worked out by core/camera-moves.ts from the rig read when it was
// pressed; letting go writes one move_camera with the same move, and the stage keeps drawing it until it has loaded the
// write. Design: docs/decisions/camera.md §10, timeline.md §6 held gestures.
import { moved, ownOf, type Move, type Rig } from '../../core/camera-moves.ts';
import type { Point3 } from '../../core/pick-under.ts';
import type { ViewDrag } from './viewpoint';
import { op } from '../api';
import { here } from '../scope';
import { refresh, tell } from '../store';
import { held, picture, type Adapter } from './held-stage';
import { errorWords } from './error-words';

const KEY = 'camera-tool';
type Pending = Promise<{ rig: Rigged; move: Move }>;

/** The rig as read for this drag: its camera, and how it stands (null until camera_rig answers). */
export type Rigged = Rig & { id: string; camera: string; position: boolean; orient?: string | null };
export type CameraDrag = {
  composition: string;
  at: number;
  from: [number, number];
  k: number;
  /** The frame's width on screen, in points: a dolly goes by the share of it the pointer moves. */
  width: number;
  /** Where the pointer is, once it is past the slop. */
  to: [number, number] | null;
  tool: 'orbit' | 'pan' | 'dolly' | 'select';
  rig: Rigged | null;
  /** What an orbit turns about: the point of the scene under the press, in the camera's container, asked of the stage
   * once (preview-stage.ts pointAt); null for move_camera's own (on the view axis, `lens` ahead) when nothing is under
   * it or the tool does not orbit; 'asking' until the stage answers. */
  about: Point3 | null | 'asking';
  move: Move | null;
  /** With a viewpoint on (#1769): the drag moves it, as pressed, and writes nothing; the camera is not read. */
  view?: ViewDrag;
};

/** The camera's values after `m`, as the stage takes a tune: its eye written as position or x, y, z, and its turn. */
function tunedOf(r: Rigged, m: Move): Record<string, unknown> {
  const mine = ownOf(r, moved(r, m));
  const eye = r.position ? { position: mine.eye } : { x: mine.eye[0], y: mine.eye[1], z: mine.eye[2] };
  return { ...eye, rotateY: mine.rotateY, rotateX: mine.rotateX, roll: mine.roll, ...(mine.target ? { target: mine.target } : {}) };
}

function cameraHeld(d: CameraDrag): Adapter {
  const w = here();
  return picture({
    key: KEY,
    doc: () => null,
    draw: (v) => {
      const r = d.rig;
      if (!r || !v || v instanceof Promise) return null;
      try {
        return { [r.id]: tunedOf(r, v as Move) };
      } catch {
        // a dolly past the target: the camera stays drawn where it last could be
        return null;
      }
    },
    write: async (v) => {
      if (!v) return false;
      try {
        const { rig, move } = v instanceof Promise ? await (v as Pending) : { rig: d.rig, move: v as Move };
        if (!rig) return false;
        await op('move_camera', { composition: d.composition, camera: rig.camera, at: d.at, ...move }, w);
        void w.run(refresh);
        return true;
      } catch (e) {
        w.run(() => tell(errorWords(e)));
        return false;
      }
    },
    drop: () => {},
    undraw: () => {},
  });
}

/** The camera dragged by `m`: drawn, nothing written. */
export const holdCamera = (d: CameraDrag, m: Move | Pending) => held().hold(cameraHeld(d), m);
/** Let go: written once. */
export const dropCamera = () => held().commit(KEY);
/** The camera as the writes sent so far leave it, for a drag begun while the last one is being written. */
export const readRig = async (composition: string, at: number, w = here()) => {
  await held(w).landed();
  return op<Rigged>('camera_rig', { composition, at }, w);
};
/** The drag given up: the camera stays where it was. */
export const cancelCamera = () => held().cancel(KEY);
