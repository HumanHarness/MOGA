// A camera's moves on the preview, as After Effects' camera tools make them (docs/decisions/camera.md §10; issue 1639):
// orbit about a point, pan in the camera's own x and y, dolly along where it looks, and look at a point. A pose in, a
// pose out, in the camera's container (its parent's carry is the caller's). The axes are the engine's own
// (engine/format/src/format.rs, `aim` and `pose`): y is down, a camera not turned looks along −z, rotateY turns it
// right, rotateX up, and a target (a two-node camera) aims it before rotateX and rotateY add to the aim. Pure.

import { RAD, add, sub, times, length, dot, anglesOf, axesOf, type Pose, type Vec, type Rig } from './parent-space.ts';
export { anglesOf, axesOf, ownOf, toWorld, toOwn, worldView, type Pose, type Vec, type Place, type Rig } from './parent-space.ts';

/** How far up or down a camera may look, so it never turns over the top (where right would flip). */
export const PITCH_LIMIT = 89;

/** Where the pose looks, as yaw and pitch: its target's direction and the turn added to it, or its own turn. */
function aimOf(p: Pose) {
  const base = p.target ? anglesOf(sub(p.target, p.eye)) : { yaw: 0, pitch: 0 };
  return { yaw: base.yaw + p.rotateY, pitch: base.pitch + p.rotateX };
}

/** The camera's right, down and forward. */
export function axesOfPose(p: Pose): [Vec, Vec, Vec] {
  const a = aimOf(p);
  return axesOf(a.yaw, a.pitch);
}

const clampPitch = (p: number) => Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, p));

/** Turned about `about` by yaw and pitch degrees, as After Effects' orbit tool: the camera moves round the point and
 * keeps looking at it as it did (the point stays where it was in the frame). A two-node camera turns about its target
 * and keeps aiming at it, whatever `about` says. */
export function orbit(p: Pose, by: { yaw: number; pitch: number }, about: Vec): Pose {
  if (p.target) {
    const t = p.target;
    const from = anglesOf(sub(t, p.eye));
    const far = length(sub(t, p.eye));
    const [, , f] = axesOf(from.yaw + by.yaw, clampPitch(from.pitch + by.pitch));
    return { ...p, eye: sub(t, times(f, far)) };
  }
  const was = aimOf(p);
  const [r, d, f] = axesOf(was.yaw, was.pitch);
  // the eye as seen from the point, in the camera's own axes: kept as the axes turn
  const v = sub(p.eye, about);
  const [a, b, c] = [dot(v, r), dot(v, d), dot(v, f)];
  const pitch = clampPitch(was.pitch + by.pitch);
  const [r2, d2, f2] = axesOf(was.yaw + by.yaw, pitch);
  const eye = add(about, add(times(r2, a), add(times(d2, b), times(f2, c))));
  return { ...p, eye, rotateY: p.rotateY + by.yaw, rotateX: p.rotateX + (pitch - was.pitch) };
}

/** Moved right by x and down by y px as the frame shows them (its own axes turned by `roll` degrees, as the engine turns
 * the frame), its target with it, as After Effects' pan (Track XY). */
export function pan(p: Pose, x: number, y: number, roll = 0): Pose {
  const [r, d] = axesOfPose(p);
  const [s, c] = [Math.sin(roll * RAD), Math.cos(roll * RAD)];
  const by = add(times(r, x * c - y * s), times(d, x * s + y * c));
  return { ...p, eye: add(p.eye, by), target: p.target && add(p.target, by) };
}

/** Moved forward by `by` px along where it looks (back when below 0), as After Effects' dolly (Track Z). A two-node
 * camera stops short of its target rather than passing it. */
export function dolly(p: Pose, by: number): Pose {
  const [, , f] = axesOfPose(p);
  if (p.target) {
    const room = dot(sub(p.target, p.eye), f);
    if (by >= room - 1) throw new Error(`a dolly of ${by} px would pass the camera's target, ${Math.round(room)} px ahead`);
  }
  return { ...p, eye: add(p.eye, times(f, by)) };
}

/** How far forward a dolly by `share` goes: a share of 1 halves the distance to what the camera frames (its target, or
 * the plane drawn at life size, `lens` ahead), -1 doubles it, as After Effects' dolly speeds up with distance. A drag
 * then feels the same however far the camera stands and never reaches what it frames. */
export function dollyBy(rig: Rig, share: number): number {
  const p = rig.pose;
  const far = p.target ? dot(sub(p.target, p.eye), axesOfPose(p)[2]) : rig.lens;
  return far * (1 - 2 ** -share);
}

/** Aimed at `point`, as After Effects' Look at Selected Layers: a two-node camera's target moves there, a one-node
 * camera turns (rotateY and rotateX) to face it. The eye stays. */
export function lookAt(p: Pose, point: Vec): Pose {
  if (length(sub(point, p.eye)) < 1e-6) throw new Error('the point to look at is where the camera stands');
  if (p.target) return { ...p, target: point };
  const a = anglesOf(sub(point, p.eye));
  return { ...p, rotateY: a.yaw, rotateX: a.pitch };
}

/** The point `ahead` px in front of the eye along where it looks: what a one-node camera orbits about by default. */
export const ahead = (p: Pose, by: number): Vec => add(p.eye, times(axesOfPose(p)[2], by));

/** One move of a camera tool, as move_camera takes it. */
export type Move = { orbit?: { x: number; y: number }; about?: Vec; pan?: { x: number; y: number }; dolly?: number };

/** The pose after a move: an orbit about `about` (default the point `lens` ahead, on the plane drawn at life size), a
 * pan as the frame shows it, or a dolly. */
export function moved(rig: Rig, m: Move): Pose {
  if (m.orbit) return orbit(rig.pose, { yaw: m.orbit.x, pitch: m.orbit.y }, m.about ?? ahead(rig.pose, rig.lens));
  if (m.pan) return pan(rig.pose, m.pan.x, m.pan.y, rig.roll);
  return dolly(rig.pose, m.dolly ?? 0);
}
