// The spatial pick (#1768): where the scene under a frame point stands in the space of the camera filming, asked of the
// preview's stage through the hit a click picks by (engine/format/src/boxes.rs `hit`, core/pick-under.ts `pointUnder`,
// the stage's `point` message). The camera tool's orbit asks it once per press (camera-tool.tsx); a handle that moves
// in depth is grabbed the same way.
import type { Point3 } from '../../core/pick-under.ts';
import { measure } from './preview-stage';

/** The point of the scene under a frame point at `t` (composition pixels and seconds), in the space of the camera filming
 * (core/pick-under.ts `pointUnder`): what the stage's hit test says is drawn there, the one path a click picks by. Null
 * over nothing in that space, on a stage that cannot say (the DOM stage), or when the answer came too late or for a
 * load no longer on. */
export async function pointAt(x: number, y: number, t: number): Promise<Point3 | null> {
  return (await measure('point', { x, y, t }))?.point ?? null;
}
