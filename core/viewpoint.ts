// The preview's viewpoints (#1769; docs/decisions/camera.md §10 "Viewpoints"): After Effects' 3D views. Besides the
// active camera (what renders), the preview may show a depth space from the front, the left, the top or a free
// viewpoint, all the Studio's own: never in the document, never rendered. A viewpoint looks at `centre` (a point on the
// plane it draws at life size, `far` ahead of its eye) along yaw and pitch, the engine's angles (y is down; yaw 0,
// pitch 0 looks along −z as a camera not turned does); front, left and top see through a long lens from far away, so
// they are nearly orthographic (a step in depth changes a size by under 2%), and keep their angles. The engine draws the
// composition from it (engine/format/src/format/viewpoint.rs); this module moves it as the camera tools move a camera
// (core/camera-moves.ts, the same orbit and pan), projects points as the engine projects them, and lays out each
// camera's frustum and the path its eye travels from `cameraPoses`. Pure.
import { RAD, add, axesOf, dot, sub, times, type Vec } from './parent-space.ts';
import { orbit as orbitPose } from './camera-moves.ts';

export type ViewName = 'front' | 'left' | 'top' | 'free';
/** What the preview shows a depth space from: the camera filming (the document's), or a viewpoint of the Studio's. */
export type Seeing = 'camera' | ViewName;
export const SEEINGS: Seeing[] = ['camera', 'front', 'left', 'top', 'free'];

export type Viewpoint = {
  name: ViewName;
  /** the point it looks at, on the plane drawn at life size */
  centre: Vec;
  /** degrees: right of −z, and up */
  yaw: number;
  pitch: number;
  /** px from the eye to the centre */
  far: number;
  /** px: the plane `lens` ahead of the eye is drawn at life size, so things at the centre are drawn `lens / far` big */
  lens: number;
};

/** As the engine takes it (`Viewpoint`): its eye, right, down and forward, and lens. */
export type EngineViewpoint = { eye: Vec; axes: [Vec, Vec, Vec]; lens: number };

/** How far away the front, left and top views stand, in frame widths: far enough that depth barely changes a size. */
const ORTHO_FAR = 60;
/** The angles of the front, left and top views: the left one stands at −x looking along +x, the top one above (−y,
 * as y is down) looking down along +y, with −z (away) at the top of the frame and the cameras at its foot. */
const ANGLES: Record<Exclude<ViewName, 'free'>, { yaw: number; pitch: number }> = {
  front: { yaw: 0, pitch: 0 },
  left: { yaw: 90, pitch: 0 },
  top: { yaw: 0, pitch: -90 },
};
/** How far round and up a free viewpoint starts from the camera it is opened from, and how much further back. */
const FREE_TURN = { yaw: -32, pitch: 18 };
const FREE_BACK = 1.8;
/** The nearest a free viewpoint comes to its centre, px; a dolly never passes it. */
const NEAREST = 20;

export const ortho = (v: Viewpoint) => v.name !== 'free';
export const axesOfView = (v: Viewpoint): [Vec, Vec, Vec] => axesOf(v.yaw, v.pitch);
export const eyeOf = (v: Viewpoint): Vec => sub(v.centre, times(axesOfView(v)[2], v.far));
export const engineView = (v: Viewpoint): EngineViewpoint => ({ eye: eyeOf(v), axes: axesOfView(v), lens: v.lens });
/** How many frame pixels one px at its centre is drawn. */
export const scaleOf = (v: Viewpoint) => v.lens / v.far;

/** What a viewpoint is opened from: the camera filming the composition (or the default 50 mm one), and the frame. */
export type Opening = { width: number; height: number; eye: Vec; forward: Vec; lens: number; zoom?: number };

/** A front, left or top view, looking at `centre` and drawing `scale` frame pixels for each px there. */
export function orthoView(name: Exclude<ViewName, 'free'>, width: number, centre: Vec, scale: number): Viewpoint {
  const far = ORTHO_FAR * width;
  return { name, centre, ...ANGLES[name], far, lens: far * scale };
}

/** The point a camera frames: on its view axis, `lens` ahead (where the plane drawn at life size is). */
export const framed = (o: Opening): Vec => add(o.eye, times(o.forward, o.lens));

/** A free viewpoint opened from a camera: turned round what it frames and pulled back, so the camera itself is seen. */
export function freeView(o: Opening): Viewpoint {
  const centre = framed(o);
  const f = o.forward;
  const yaw = Math.atan2(f[0], -f[2]) / RAD;
  const pitch = Math.asin(Math.max(-1, Math.min(1, -f[1]))) / RAD;
  const far = o.lens * FREE_BACK;
  return { name: 'free', centre, yaw: yaw + FREE_TURN.yaw, pitch: Math.max(-89, Math.min(89, pitch + FREE_TURN.pitch)), far, lens: o.lens };
}

/** A free view turned as `v`, moved back (or nearer) until every point is on its frame with a margin: its centre the
 * middle of the points, each point needing the eye far enough back that it lands inside. */
function fittedFree(v: Viewpoint, o: Opening, points: Vec[]): Viewpoint {
  if (!points.length) return v;
  const [r, d, f] = axesOfView(v);
  const mid = (k: number) => (Math.max(...points.map((p) => p[k]!)) + Math.min(...points.map((p) => p[k]!))) / 2;
  const centre: Vec = [mid(0), mid(1), mid(2)];
  const [hw, hh] = [(o.width / 2) * 0.85, (o.height / 2) * 0.85];
  let far = NEAREST;
  for (const p of points) {
    const q = sub(p, centre);
    // a point at q from the centre lands at lens · (q·r) / (far + q·f) across: far enough back that it is inside
    const need = Math.max((v.lens * Math.abs(dot(q, r))) / hw, (v.lens * Math.abs(dot(q, d))) / hh) - dot(q, f);
    far = Math.max(far, need, NEAREST - dot(q, f));
  }
  return { ...v, centre, far };
}

/** A view of `name` that frames `points` (the frame on the plane at life size, the cameras' eyes and paths) with a margin. */
export function fitted(name: ViewName, o: Opening, points: Vec[]): Viewpoint {
  if (name === 'free') return fittedFree(freeView(o), o, points);
  const probe = orthoView(name, o.width, framed(o), 1);
  const [r, d] = axesOfView(probe);
  const across = points.map((p) => dot(p, r));
  const down = points.map((p) => dot(p, d));
  const span = (xs: number[]) => (xs.length ? Math.max(...xs) - Math.min(...xs) : 0);
  const mid = (xs: number[]) => (xs.length ? (Math.max(...xs) + Math.min(...xs)) / 2 : 0);
  // the middle of what it frames, kept at the depth of what the camera frames along the view's own axis
  const c = framed(o);
  const f = axesOfView(probe)[2];
  const centre = add(add(times(r, mid(across)), times(d, mid(down))), times(f, dot(c, f)));
  const scale = Math.min(o.width / Math.max(1, span(across) * 1.25), o.height / Math.max(1, span(down) * 1.25));
  return orthoView(name, o.width, centre, Math.max(0.02, Math.min(8, scale)));
}

/** Where a point lands on the frame (width × height) seen from `v`: x, y and how far ahead of the eye (none behind it). */
export function project(v: EngineViewpoint, width: number, height: number, p: Vec): [number, number, number] | null {
  const q = sub(p, v.eye);
  const [r, d, f] = v.axes;
  const ahead = dot(q, f);
  if (ahead <= 1e-6) return null;
  const s = v.lens / ahead;
  return [width / 2 + dot(q, r) * s, height / 2 + dot(q, d) * s, ahead];
}

/** One move of a camera tool on a viewpoint: what the person dragged, as camera-tool.tsx works it out. */
export type ViewMove = { orbit?: { x: number; y: number }; about?: Vec | null; pan?: { x: number; y: number }; dolly?: number };

/** The viewpoint after a move. An orbit turns a free one about `about` (the point under the press, else its centre)
 * and turns a front, left or top one into a free one from where it stood; a pan moves it by frame pixels as drawn at
 * its centre; a dolly by `share` halvings of how far it stands (a front, left or top one zooms instead, as it has no
 * depth to go through). */
export function moveView(v: Viewpoint, m: ViewMove): Viewpoint {
  if (m.orbit) {
    // a front, left or top view turned becomes a free one where it stood, at a frame's width and a half, the same size
    const from = ortho(v) ? { ...v, name: 'free' as const, far: (v.far / ORTHO_FAR) * 1.5, lens: (v.far / ORTHO_FAR) * 1.5 * scaleOf(v) } : v;
    const about = m.about ?? from.centre;
    const pose = orbitPose({ eye: eyeOf(from), rotateX: from.pitch, rotateY: from.yaw, target: null }, { yaw: m.orbit.x, pitch: m.orbit.y }, about);
    const [, , f] = axesOf(pose.rotateY, pose.rotateX);
    // the centre stays on the new view axis, as far ahead as it was
    return { ...from, centre: add(pose.eye, times(f, from.far)), yaw: pose.rotateY, pitch: pose.rotateX };
  }
  if (m.pan) {
    const [r, d] = axesOfView(v);
    const k = scaleOf(v);
    const by = add(times(r, m.pan.x / k), times(d, m.pan.y / k));
    return { ...v, centre: add(v.centre, by) };
  }
  const share = m.dolly ?? 0;
  if (ortho(v)) return { ...v, lens: v.lens * 2 ** share };
  const far = Math.max(NEAREST, v.far * 2 ** -share);
  return { ...v, far };
}

/** One camera's pose at one frame, as the stage answers `cameraPoses`. */
export type CameraPose = { eye: Vec; axes: [Vec, Vec, Vec]; lens: number; zoom: number; roll: number };
export type CameraPoses = { width: number; height: number; frames: number[]; active: (string | null)[]; cameras: { id: string; poses: CameraPose[] }[] };

/** A camera's frustum: its eye and the four corners of what it films on the plane it draws at life size (`lens`
 * ahead), top left, top right, bottom right, bottom left, as the engine's projection inverts them (roll included). */
export function frustumOf(p: CameraPose, width: number, height: number): { eye: Vec; corners: [Vec, Vec, Vec, Vec] } {
  const [r, d, f] = p.axes;
  const k = Math.max(1e-9, p.lens * p.zoom);
  const [sn, cs] = [Math.sin(-p.roll * RAD), Math.cos(-p.roll * RAD)];
  const corner = (x: number, y: number): Vec => {
    // frame offset from the centre, read back through the roll onto the camera's own right and down
    const [sx, sy] = [(x - width / 2) / k, (y - height / 2) / k];
    const [vr, vd] = [cs * sx + sn * sy, -sn * sx + cs * sy];
    return add(p.eye, times(add(add(times(r, vr), times(d, vd)), f), p.lens));
  };
  return { eye: p.eye, corners: [corner(0, 0), corner(width, 0), corner(width, height), corner(0, height)] };
}

/** The frames a camera's path is sampled at over `frames` frames: every frame up to `most`, else evenly with the last
 * one too, so a long composition costs no more than a short one. */
export function pathFrames(frames: number, most = 240): number[] {
  const last = Math.max(0, frames - 1);
  const step = Math.max(1, Math.ceil(frames / most));
  const out: number[] = [];
  for (let f = 0; f <= last; f += step) out.push(f);
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

/** A 3D polyline as drawn from `v`: runs of frame points, broken where it passes behind the eye (each piece cut at a
 * plane `near` px ahead). */
export function projectLine(v: EngineViewpoint, width: number, height: number, points: Vec[], near = 1): [number, number][][] {
  const f = v.axes[2];
  const ahead = (p: Vec) => dot(sub(p, v.eye), f);
  const at = (p: Vec) => project(v, width, height, p)!;
  const runs: [number, number][][] = [];
  let run: [number, number][] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const a = ahead(p);
    const prev = i ? points[i - 1]! : null;
    const pa = prev ? ahead(prev) : a;
    if (a >= near) {
      if (prev && pa < near) {
        // coming out from behind: from the point where it crosses the near plane
        const cut = add(prev, times(sub(p, prev), (near - pa) / (a - pa)));
        run.push(at(cut).slice(0, 2) as [number, number]);
      }
      run.push(at(p).slice(0, 2) as [number, number]);
    } else if (prev && pa >= near) {
      const cut = add(prev, times(sub(p, prev), (pa - near) / (pa - a)));
      run.push(at(cut).slice(0, 2) as [number, number]);
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  return runs.filter((r) => r.length > 1);
}

/** The lines of a frustum as drawn from `v`: eye to each corner, and round the corners. */
export function frustumLines(v: EngineViewpoint, width: number, height: number, fr: ReturnType<typeof frustumOf>): [number, number][][] {
  const [a, b, c, d] = fr.corners;
  return [...[a, b, c, d].flatMap((k) => projectLine(v, width, height, [fr.eye, k])), ...projectLine(v, width, height, [a, b, c, d, a])];
}

/** What a viewpoint is opened from: the camera filming at frame `at` (or the composition's first, or the 50 mm lens a
 * layer in depth sees through where none does), and the points it should frame: the composition's frame on the plane
 * drawn at life size, every camera's path and the frustums at `at`. */
export function openingOf(p: CameraPoses, at: number, width: number, height: number): { o: Opening; points: Vec[] } {
  const i = p.frames.lastIndexOf(at);
  const k = i < 0 ? 0 : i;
  const active = p.active[k];
  const cam = p.cameras.find((c) => c.id === active) ?? p.cameras[0];
  const lens = (width * 50) / 36;
  const pose = cam?.poses[k];
  const o: Opening = pose
    ? { width, height, eye: pose.eye, forward: pose.axes[2], lens: pose.lens || lens, zoom: pose.zoom }
    : { width, height, eye: [width / 2, height / 2, lens], forward: [0, 0, -1], lens };
  const points: Vec[] = [
    [0, 0, 0],
    [width, 0, 0],
    [width, height, 0],
    [0, height, 0],
  ];
  for (const c of p.cameras) {
    for (const q of c.poses) points.push(q.eye);
    const now = c.poses[k];
    if (now) points.push(...frustumOf(now, width, height).corners);
  }
  return { o, points };
}
