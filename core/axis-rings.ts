// The preview's rotation rings (#2000), beside its axis arrows (core/axis-handles.ts): an element in depth picked alone
// shows three rings about the point it turns about (its anchor, or the point its originZ puts in front of it), one per
// axis, X red, Y green, Z blue, in the space it is seen in (world) or along its own axes as drawn (local). A drag on one
// turns it about that axis only: the pointer is read back onto the ring's plane through the camera, so the point pressed
// stays under the pointer; a ring seen nearly edge on (its narrow side under EDGE_ON of its wide one) is a line on the
// frame, and the drag along that line turns it instead, its near side following the hand. The write is a change of its
// own rotateX, rotateY and rotate (transform_elements `rotate: { x, y, z }`), only of those the turn changes: a turn
// about its own z (local) is its rotate alone. Its plane as drawn is `parent · Rx · Ry · Rz` (engine/format Node::turn_vector,
// the layers it follows turning it, their scales not), so a turn G about an axis of the space it is seen in is
// `Rx' · Ry' · Rz' = parentᵀ · G · parent · Rx · Ry · Rz`, read back as the angles nearest the ones it had (keyframes
// then ease the short way). Pure: the Studio draws and drags with it (transform-box.tsx, axis-gizmo.tsx, held-axis.ts);
// test/axis-handles.test.ts walks it at random against the engine.
import {
  add,
  AXES,
  cross,
  dot,
  EDGE_ON,
  lerp,
  meet,
  pull,
  seen,
  toSegment,
  UNIT,
  type Axes,
  type Axis,
  type Depth,
  type Handle,
  type Vec,
} from './axis-handles.ts';
import type { Pt } from './preview-boxes.ts';

/** Which axes the handles go along: those of the space the element is seen in, or its own as drawn. */
export type AxisSpace = 'world' | 'local';
/** A 3 × 3 matrix, row by row. */
type M3 = [Vec, Vec, Vec];

/** A ring as drawn: about axis `n` (unit, in the element's space), through `about`, along `e1` and `e2` (unit, e1 × e2
 * = n) at radius `r` (in that space); `points` on the frame, the ring's samples in order of growing angle (closed);
 * `edgeOn` when it is seen nearly edge on, a line (EDGE_ON). */
export type Ring = { axis: Axis; n: Vec; e1: Vec; e2: Vec; r: number; about: Vec; centre: Pt; points: Pt[]; edgeOn: boolean };

/** How finely a ring is drawn. */
const SAMPLES = 72;
const RAD = Math.PI / 180;

const norm = (v: Vec): Vec => {
  const l = Math.hypot(...v);
  return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 0];
};
const mul = (a: M3, b: M3): M3 => a.map((r) => [0, 1, 2].map((c) => r[0] * b[0][c]! + r[1] * b[1][c]! + r[2] * b[2][c]!)) as M3;
const apply = (m: M3, v: Vec): Vec => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
const transpose = (m: M3): M3 => [0, 1, 2].map((c) => [m[0][c]!, m[1][c]!, m[2][c]!]) as M3;
/** Columns to a matrix. */
const ofColumns = ([a, b, c]: [Vec, Vec, Vec]): M3 => [
  [a[0], b[0], c[0]],
  [a[1], b[1], c[1]],
  [a[2], b[2], c[2]],
];

/** Its own turn, `Rx · Ry · Rz` of rotateX, rotateY and rotate in degrees (as the engine turns a vector: spin, then
 * rotateY, then rotateX). */
export function ownTurn([x, y, z]: Vec): M3 {
  const [sa, ca, sb, cb, sc, cc] = [Math.sin(x * RAD), Math.cos(x * RAD), Math.sin(y * RAD), Math.cos(y * RAD), Math.sin(z * RAD), Math.cos(z * RAD)];
  const rx: M3 = [
    [1, 0, 0],
    [0, ca, -sa],
    [0, sa, ca],
  ];
  const ry: M3 = [
    [cb, 0, sb],
    [0, 1, 0],
    [-sb, 0, cb],
  ];
  const rz: M3 = [
    [cc, -sc, 0],
    [sc, cc, 0],
    [0, 0, 1],
  ];
  return mul(rx, mul(ry, rz));
}

/** A turn of `deg` degrees about unit axis `n` (right-handed in the element's space). */
export function turnAbout(n: Vec, deg: number): M3 {
  const [s, c] = [Math.sin(deg * RAD), Math.cos(deg * RAD)];
  const [x, y, z] = n;
  const k = 1 - c;
  return [
    [c + x * x * k, x * y * k - z * s, x * z * k + y * s],
    [y * x * k + z * s, c + y * y * k, y * z * k - x * s],
    [z * x * k - y * s, z * y * k + x * s, c + z * z * k],
  ];
}

/** Its plane as drawn: the layers it follows after its own turn. */
const drawnTurn = (d: Depth): M3 | null => (d.turn ? mul(ofColumns(d.turn.parent), ownTurn(d.turn.angles)) : null);

/** The axes the handles go along: the space's (world), or its own as drawn (local: its x and y, flipped where it is
 * drawn mirrored, and their normal). Null for local where it says nothing of its turn. */
export function axesOf(d: Depth, space: AxisSpace): Axes | null {
  if (space === 'world') return UNIT;
  const m = drawnTurn(d);
  if (!m) return null;
  const t = transpose(m);
  const x: Vec = t[0].map((v) => v * d.turn!.mirror[0]) as Vec;
  const y: Vec = t[1].map((v) => v * d.turn!.mirror[1]) as Vec;
  return { x, y, z: norm(cross(x, y)) };
}

/** The rings for an element seen as `d`, each about `radius` frame pixels across its wide side, about the axes of
 * `space`; none where it says nothing of its turn, and none for a ring any part of which is at or behind the eye. */
export function ringsOf(d: Depth, radius: number, space: AxisSpace): Ring[] {
  const axes = axesOf(d, space);
  const about = d.turn?.about;
  const centre = about && seen(d, about);
  if (!axes || !about || !centre) return [];
  return AXES.flatMap((axis) => {
    const n = norm(axes[axis]);
    // e1 across n, away from whichever unit axis n runs along most
    const away: Vec = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const e1 = norm(cross(away, n));
    const e2 = cross(n, e1);
    const most = Math.max(pull(d, e1, about), pull(d, e2, about));
    if (!(most > 0)) return [];
    const r = radius / most;
    const points: Pt[] = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const a = (2 * Math.PI * i) / SAMPLES;
      const p = seen(d, add(add(about, e1, r * Math.cos(a)), e2, r * Math.sin(a)));
      if (!p) return [];
      points.push(p);
    }
    const far = points.map((p) => Math.hypot(p[0] - centre[0], p[1] - centre[1]));
    const edgeOn = Math.min(...far) < EDGE_ON * Math.max(...far);
    return [{ axis, n, e1, e2, r, about, centre, points, edgeOn }];
  });
}

/** How far frame point `p` is from a ring as drawn. */
export const toRing = (g: Ring, p: Pt): number => Math.min(...g.points.slice(1).map((q, i) => toSegment(p, g.points[i]!, q)));

/** The ring a press at `p` takes (frame pixels; reach: how near counts), when no arrow does (they come first): the
 * nearest within reach, the last drawn on a tie. */
export function grabRing(rings: Ring[], p: Pt, reach: number): Ring | null {
  let best: Ring | null = null;
  let near = reach;
  for (const g of rings) {
    const n = toRing(g, p);
    if (n <= near) [best, near] = [g, n];
  }
  return best;
}

/** The angle (degrees) of frame point `p` about the ring, where its line of sight meets the ring's plane; null where it
 * meets it at or behind the eye, or runs along it. */
export function angleOn(d: Depth, g: Ring, p: Pt): number | null {
  const ab = meet(d, g.about, g.e1, g.e2, p);
  return ab && Math.atan2(ab[1], ab[0]) / RAD;
}

/** A ring's drag as pressed: on a ring seen edge on, the line it is drawn as (unit, its near side's way round) and its
 * half length (frame pixels); else the angle pressed. Fixed at the press: a change of view during the drag does not
 * change how it is read. */
export type RingGrip = { g: Ring; from: Pt; line: Pt; half: number } | { g: Ring; from: Pt; angle: number };

export function gripOf(d: Depth, g: Ring, from: Pt): RingGrip | null {
  if (!g.edgeOn) {
    const angle = angleOn(d, g, from);
    return angle === null ? null : { g, from, angle };
  }
  // the ring's wide side on the frame, from its centre to its farthest sample
  const far = g.points.reduce((a, p) => (Math.hypot(p[0] - g.centre[0], p[1] - g.centre[1]) > Math.hypot(a[0] - g.centre[0], a[1] - g.centre[1]) ? p : a));
  const half = Math.hypot(far[0] - g.centre[0], far[1] - g.centre[1]);
  if (!(half > 0)) return null;
  let line: Pt = [(far[0] - g.centre[0]) / half, (far[1] - g.centre[1]) / half];
  // its near side's way round as the angle grows: the hand drags that side
  let near = 0;
  let w = Infinity;
  for (let i = 0; i < SAMPLES; i++) {
    const a = (2 * Math.PI * i) / SAMPLES;
    const q = add(add(g.about, g.e1, g.r * Math.cos(a)), g.e2, g.r * Math.sin(a));
    const ahead = d.view[8]! * q[0] + d.view[9]! * q[1] + d.view[10]! * q[2] + d.view[11]!;
    if (ahead < w) [w, near] = [ahead, i];
  }
  const [a, b] = [g.points[(near + SAMPLES - 1) % SAMPLES]!, g.points[near + 1]!];
  if ((b[0] - a[0]) * line[0] + (b[1] - a[1]) * line[1] < 0) line = [-line[0], -line[1]];
  return { g, from, line, half };
}

/** The turn (degrees) of a drag from the grip to frame point `to`; `last`, the turn it had (so a turn past half way
 * round keeps going). Null where the pointer cannot be read onto the ring (the drag keeps its last turn). Shift snaps it
 * to `step` degrees. */
export function ringTurn(d: Depth, k: RingGrip, to: Pt, last: number, step = 0): number | null {
  let deg: number;
  if ('line' in k) deg = ((to[0] - k.from[0]) * k.line[0] + (to[1] - k.from[1]) * k.line[1]) / k.half / RAD;
  else {
    const now = angleOn(d, k.g, to);
    if (now === null) return null;
    // the turn nearest the last one
    const raw = now - k.angle;
    deg = raw + 360 * Math.round((last - raw) / 360);
  }
  return step > 0 ? Math.round(deg / step) * step : deg;
}

/** Its own rotateX, rotateY and rotate after a turn of `deg` degrees about unit axis `n` (in the space it is seen in),
 * the angles nearest the ones it has; null where it says nothing of its turn. */
export function turnedAngles(d: Depth, n: Vec, deg: number): Vec | null {
  if (!d.turn) return null;
  const p = ofColumns(d.turn.parent);
  const m = mul(transpose(p), mul(turnAbout(n, deg), mul(p, ownTurn(d.turn.angles))));
  return anglesOf(m, d.turn.angles);
}

/** The rotateX, rotateY and rotate whose `Rx · Ry · Rz` is `m`, the nearest of its two readings (and of their turns
 * by 360°) to `near`. */
export function anglesOf(m: M3, near: Vec): Vec {
  const close = (a: number, to: number) => a + 360 * Math.round((to - a) / 360);
  const b = Math.asin(Math.max(-1, Math.min(1, m[0][2]))) / RAD;
  let readings: Vec[];
  if (Math.cos(b * RAD) > 1e-6) {
    const a = Math.atan2(-m[1][2], m[2][2]) / RAD;
    const c = Math.atan2(-m[0][1], m[0][0]) / RAD;
    readings = [
      [a, b, c],
      [a + 180, 180 - b, c + 180],
    ];
  } else {
    // turned a quarter about y: x and z turn about the same axis, so z keeps what it had
    const c = near[2];
    const s = Math.atan2(m[1][0], m[1][1]) / RAD;
    readings = [b > 0 ? [s - c, 90, c] : [c - s, -90, c]];
  }
  const fitted = readings.map((r) => r.map((v, i) => close(v, near[i]!)) as Vec);
  const off = (r: Vec) => r.reduce((s, v, i) => s + Math.abs(v - near[i]!), 0);
  return fitted.reduce((a, r) => (off(r) < off(a) ? r : a));
}

/** The change of its own rotateX, rotateY and rotate from `was` to `now`, with what is only rounding left out (the
 * file keeps 4 places): a keyed one not turned gets no key. */
export const tidyTurn = (was: Vec, now: Vec): { x?: number; y?: number; z?: number } =>
  Object.fromEntries(
    (['x', 'y', 'z'] as const).flatMap((a, i) => {
      const by = +(+now[i]!.toFixed(4) - +was[i]!.toFixed(4)).toFixed(4);
      return Math.abs(by) > 1e-6 ? [[a, by]] : [];
    }),
  );

/** A frame point turned by `deg` about the ring's axis through the point it turns about, for checking corners as drawn
 * against a turn (the monkey test). */
export const turnedPoint = (g: Pick<Ring, 'n' | 'about'>, deg: number, p: Vec): Vec => add(g.about, apply(turnAbout(g.n, deg), add(p, g.about, -1)));

/** Where to take a ring by its mark (assistive technologies and tests): the point of it farthest from the arrows and the
 * other rings that a press there takes, or null when every point of it is nearer something else. */
export function ringMark(g: Ring, rings: Ring[], arrows: Handle[], reach: number): Pt | null {
  let best: Pt | null = null;
  let room = -1;
  for (const p of g.points.slice(0, -1)) {
    if (grabRing(rings, p, reach) !== g) continue;
    const gap = Math.min(...arrows.map((h) => toSegment(p, lerp(h.from, h.to, 0.2), h.to)), Infinity);
    if (gap > reach && gap > room) [best, room] = [p, gap];
  }
  return best;
}
