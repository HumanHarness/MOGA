// Parent space for TSX layers and cameras. Operations, preview drags and writes share the same
// conversions. Compare against Rust projection in test/tsx-camera-moves.test.ts.
export type Vec = [number, number, number];

/** Where a camera stands and how it is turned: its eye, rotateY and rotateX in degrees, and its target when it has one. */
export type Pose = { eye: Vec; rotateY: number; rotateX: number; target: Vec | null };

/** Camera layers in composition coordinates. All frame intervals exclude their end. */
export type CameraPlan = {
  fps: number;
  frames: number;
  frame: number;
  at: number;
  active: string | null;
  gaps: [number, number][];
  cameras: {
    id: string;
    start: number;
    duration: number | null;
    span: [number, number];
    effective: [number, number][];
    off: boolean;
    parent?: string;
    local: {
      position: Vec;
      target: Vec | null;
      orient: 'path' | null;
      rotateX: number;
      rotateY: number;
      roll: number;
      lens: number;
      zoom: number;
      focusDistance: number;
      aperture: number;
      shutter: number;
      motionBlurOff: boolean;
    };
    world: { eye: Vec; forward: Vec; right: Vec; down: Vec; roll: number };
  }[];
};

export const RAD = Math.PI / 180;
export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const times = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec) => Math.hypot(a[0], a[1], a[2]);

/** A direction as degrees: yaw to the right of −z, pitch up (y is down). */
export function anglesOf(d: Vec): { yaw: number; pitch: number } {
  const n = length(d);
  if (n < 1e-9) return { yaw: 0, pitch: 0 };
  return { yaw: Math.atan2(d[0], -d[2]) / RAD, pitch: Math.asin(Math.max(-1, Math.min(1, -d[1] / n))) / RAD };
}

/** Right, down and forward of a camera looking at yaw and pitch degrees, with no roll: the engine's `aim`. */
export function axesOf(yaw: number, pitch: number): [Vec, Vec, Vec] {
  const [sy, cy] = [Math.sin(yaw * RAD), Math.cos(yaw * RAD)];
  const [sp, cp] = [Math.sin(pitch * RAD), Math.cos(pitch * RAD)];
  const f: Vec = [sy * cp, -sp, -cy * cp];
  const r: Vec = [cy, 0, sy];
  const d: Vec = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return [r, d, f];
}

/** Parent transform, matching Node::carry. Stretch the local offset before Rx · Ry · Rz.
 * Scale changes distances, never the direction of an optical axis. */
export type Place = { x: number; y: number; z: number; rotate: number; scale: number; rotateX: number; rotateY: number; scaleZ: number };

type Basis = [Vec, Vec, Vec];

const turn = (a: Vec, b: Vec, n: number): Vec => add(times(a, Math.cos(n * RAD)), times(b, Math.sin(n * RAD)));
function basis(p: Place): Basis {
  const x = p.rotateX * RAD,
    y = p.rotateY * RAD;
  const [sx, cx, sy, cy] = [Math.sin(x), Math.cos(x), Math.sin(y), Math.cos(y)];
  const u: Vec = [cy, sx * sy, -cx * sy],
    v: Vec = [0, cx, sx];
  return [turn(u, v, p.rotate), turn(v, u, -p.rotate), [sy, -sx * cy, cx * cy]];
}
function apply(b: Basis, v: Vec, inverse: boolean): Vec {
  if (inverse) return [dot(b[0], v), dot(b[1], v), dot(b[2], v)];
  return add(add(times(b[0], v[0]), times(b[1], v[1])), times(b[2], v[2]));
}
function through(chain: Place[], v: Vec, inverse: boolean, point: boolean): Vec {
  for (const p of inverse ? [...chain].reverse() : chain) {
    const origin: Vec = [p.x, p.y, p.z];
    if (!point) v = apply(basis(p), v, inverse);
    else if (inverse) {
      if (p.scale === 0 || p.scaleZ === 0) throw Error('Cannot preserve a place through a parent with zero scale or scaleZ');
      const [x, y, z] = apply(basis(p), sub(v, origin), true);
      v = [x / p.scale, y / p.scale, z / (p.scale * p.scaleZ)];
    } else v = add(origin, apply(basis(p), [v[0] * p.scale, v[1] * p.scale, v[2] * p.scale * p.scaleZ], false));
  }
  return v;
}
export const toWorld = (chain: Place[], p: Vec) => through(chain, p, false, true);
export const toOwn = (chain: Place[], p: Vec) => through(chain, p, true, true);
const closest = (deg: number, ref: number) => deg + 360 * Math.round((ref - deg) / 360);
const around = (chain: Place[]) => chain.reduce((r, p) => r + p.rotate, 0);
const tilted = (chain: Place[]) => chain.some((p) => p.rotateX !== 0 || p.rotateY !== 0);

/** Write the axes in the layer's rotation order. At a pole, hold Z and solve the remaining free angle. */
function layerAngles([u, v, w]: Basis, p: Place) {
  const cos = Math.hypot(w[1], w[2]);
  const rotateY = Math.atan2(w[0], cos) / RAD;
  const rotate = cos < 1e-10 ? p.rotate : Math.atan2(-v[0], u[0]) / RAD;
  const rotateX = cos < 1e-10 ? Math.atan2(v[2], v[1]) / RAD - Math.sign(w[0]) * rotate : Math.atan2(-w[1], w[2]) / RAD;
  return { rotateX: closest(rotateX, p.rotateX), rotateY: closest(rotateY, p.rotateY), rotate: closest(rotate, p.rotate) };
}
type Angles = { rotateX: number; rotateY: number; roll: number };
/** Cameras look down -Z. The right vector disambiguates roll when the parent tilts. */
function view(chain: Place[], a: Angles, inverse: boolean, aimed: boolean): Angles {
  if (!chain.length) return a;
  const roll = a.roll + (inverse ? -1 : 1) * around(chain);
  if (aimed || (!tilted(chain) && a.rotateX === 0 && a.rotateY === 0)) return { ...a, roll };
  const [r, d, f] = axesOf(a.rotateY, a.rotateX);
  const forward = through(chain, f, inverse, false),
    right = through(chain, turn(r, d, a.roll), inverse, false);
  const { yaw, pitch } = anglesOf(forward);
  const [u, v] = axesOf(yaw, pitch);
  return { rotateX: pitch, rotateY: yaw, roll: Math.atan2(dot(right, v), dot(right, u)) / RAD };
}
export function reparent(p: Place, from: Place[], to: Place[], camera: boolean, aimed: boolean): Place {
  const [x, y, z] = toOwn(to, toWorld(from, [p.x, p.y, p.z]));
  const ratio = (k: 'scale' | 'scaleZ') => from.reduce((n, a) => n * a[k], p[k]) / to.reduce((n, a) => n * a[k], 1);
  const next = { ...p, x, y, z, scale: ratio('scale'), scaleZ: ratio('scaleZ') };
  if (camera) {
    const a = view(to, view(from, { ...p, roll: p.rotate }, false, aimed), true, aimed);
    return { ...next, rotate: a.roll, rotateX: a.rotateX, rotateY: a.rotateY };
  }
  if (!tilted(from) && !tilted(to) && !p.rotateX && !p.rotateY) return { ...next, rotate: p.rotate + around(from) - around(to) };
  const axes = basis(p).map((v) => through(to, through(from, v, false, false), true, false)) as Basis;
  return { ...next, ...layerAngles(axes, p) };
}
export function worldView(chain: Place[], pose: Pose, roll: number) {
  const a = view(chain, { ...pose, roll }, false, !!pose.target);
  return { pose: { ...pose, eye: toWorld(chain, pose.eye), rotateX: a.rotateX, rotateY: a.rotateY }, roll: a.roll };
}

/** A camera as the preview's camera tool moves it: its pose in its container, the layers it follows (nearest first),
 * its roll as the frame shows it (its own and its parents' turns), and its lens (px). */
export type Rig = { pose: Pose; chain: Place[]; local?: Angles; roll: number; lens: number };
/** A pose as the camera's own values: its eye in its own space (through the layers it follows), its turn and target. */
export function ownOf(rig: Rig, p: Pose) {
  const a = view(rig.chain, { ...p, roll: rig.roll }, true, !!p.target);
  const ref = rig.local ?? a;
  const unchanged = p.rotateX === rig.pose.rotateX && p.rotateY === rig.pose.rotateY;
  return {
    eye: toOwn(rig.chain, p.eye),
    target: p.target,
    ...(unchanged
      ? ref
      : {
          rotateX: closest(a.rotateX, ref.rotateX),
          rotateY: closest(a.rotateY, ref.rotateY),
          roll: closest(a.roll, ref.roll),
        }),
  };
}
