// A Camera that follows a layer through a spring, as the Studio, agents and MCP read and switch it
// (docs/decisions/camera.md §4c; issue 627). The engine takes `follow={ref("id")}` and `followSpring={{ bounce,
// duration }}` (or a spring token) and draws the eye where the spring carries the layer's centre, plus the camera's own
// x, y, z as an offset (engine/format/src/format/follow.rs). So following must not lose where the camera stood when it
// was written with keys (a baked path) or an expression, and the file must compile at every step (the engine refuses
// follow with parent or orient): the place is parked, whole, in a comment line right above the camera, and comes back
// as written when following stops. Pure: ops/registry/tsx-camera-follow.ts reads the file and writes the tree this
// answers. Modelled in formal/camera-follow.
import type { TsxEl } from './tsx-tree.ts';
import { layerRef, sourceOf, valueOf } from './tsx-values.ts';

/** Where a camera's place is written: x, y, z or position. While it follows, these are its offset from the layer. */
export const PLACE = ['position', 'x', 'y', 'z'] as const;
/** A spring by feel; the engine's default when followSpring is left out. */
export type Spring = { bounce: number; duration: number };
export const SPRING: Spring = { bounce: 0, duration: 0.5 };

/** A camera's follow as written. `spring`: by feel, a token (`{md.sys.motion.spring…}`), or the default (null).
 * `offset`: how the offset is written (none: centred, life size). `parked`: whether a place waits to come back. */
export type Follow = {
  on: string | null;
  spring: Spring | string | null;
  offset: 'none' | 'number' | 'keys' | 'expression';
  parked: boolean;
};

const PARKED = 'moga-parked follow place ';

/** A spring source as the engine reads it: `{{ bounce: 0.2, duration: 0.6 }}` or `"{md.sys.motion.spring…}"`. */
export function springOf(src: string | undefined): Spring | string | null {
  if (src === undefined) return null;
  const v = valueOf(src);
  if (v.kind === 'text') return v.text;
  const num = (k: string) => {
    const m = new RegExp(`\\b${k}\\s*:\\s*(-?[\\d.]+)`).exec(src);
    return m ? Number(m[1]) : undefined;
  };
  return { bounce: num('bounce') ?? SPRING.bounce, duration: num('duration') ?? SPRING.duration };
}

export const springSource = (s: Spring) => `{{bounce: ${+s.bounce.toFixed(4)}, duration: ${+s.duration.toFixed(4)}}}`;

/** The place attributes parked while it follows, as written, or null. */
export function parkedOf(el: TsxEl): Record<string, string> | null {
  const line = el.lead?.find((l) => l.startsWith(PARKED));
  if (!line) return null;
  try {
    const v = JSON.parse(line.slice(PARKED.length)) as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const out: Record<string, string> = {};
    for (const [k, s] of Object.entries(v)) if ((PLACE as readonly string[]).includes(k) && typeof s === 'string') out[k] = s;
    return out;
  } catch {
    return null;
  }
}

/** Its comment lines with `place` parked, or none (null). A comment never holds its own end. */
export function withParked(lead: string[] | undefined, place: Record<string, string> | null): string[] | undefined {
  const rest = (lead ?? []).filter((l) => !l.startsWith(PARKED));
  const out = place === null ? rest : [...rest, PARKED + JSON.stringify(place).replaceAll('*/', '*\\/')];
  return out.length ? out : undefined;
}

/** How one place attribute is written: a number (or a literal point), keys, or worked out. */
function kindOf(src: string): 'number' | 'keys' | 'expression' {
  const v = valueOf(src);
  if (v.kind === 'number' || (v.kind === 'source' && /^\{\s*\[\s*-?[\d.]+\s*,\s*-?[\d.]+\s*,\s*-?[\d.]+\s*\]\s*\}$/.test(src))) return 'number';
  return v.kind === 'keys' ? 'keys' : 'expression';
}

function offsetKind(el: TsxEl): Follow['offset'] {
  const kinds = PLACE.map((k) => el.attrs[k]).flatMap((s) => (s === undefined ? [] : [kindOf(s)]));
  if (!kinds.length) return 'none';
  if (kinds.includes('expression')) return 'expression';
  return kinds.includes('keys') ? 'keys' : 'number';
}

export function followOf(el: TsxEl): Follow {
  return {
    on: el.attrs.follow === undefined ? null : (layerRef(el.attrs.follow) ?? null),
    spring: springOf(el.attrs.followSpring),
    offset: offsetKind(el),
    parked: parkedOf(el) !== null,
  };
}

/** The ids a camera among `siblings` may follow, as the engine finds them: the layers of its container and of the
 * groups in it, never itself, another camera or a sound. */
export function followable(siblings: TsxEl[], camera: string): string[] {
  return siblings.flatMap((e) =>
    e.id === camera || e.tag === 'Audio' || e.tag === 'Camera' ? [] : [e.id, ...(e.tag === 'Group' ? followable(e.children, camera) : [])],
  );
}

/** What a follow change asks for: follow a layer (its id, or with a spring and an offset), or stop (null). */
export type FollowTo = null | string | { on: string; bounce?: number; duration?: number; offset?: [number, number, number] };

/** The steps of a switch, all one change: attributes set or removed, the parked place (undefined: as it was), and an
 * offset to write at the moment (each axis keyed when keyed). A refusal says why and what to do instead. */
export type FollowPlan =
  | { attrs: Record<string, string | null>; parked: Record<string, string> | null | undefined; offset?: [number, number, number]; changed: boolean }
  | { why: string; code: 'camera/follow_target' | 'camera/follow_written' };

const sameSpring = (a: Spring | null, b: Spring) => {
  const s = a ?? SPRING;
  return Math.abs(s.bounce - b.bounce) < 1e-9 && Math.abs(s.duration - b.duration) < 1e-9;
};

/** The switch from `el`'s follow to `to`. `beside`: the layers it may follow; `eye`: where it stands at the moment
 * (the engine's), which a camera that stops following with nothing parked keeps, so the frame there does not change. */
export function followPlan(el: TsxEl, to: FollowTo, beside: string[], eye: [number, number, number] | null): FollowPlan {
  const was = followOf(el);
  if (to === null) {
    if (was.on === null) return { attrs: {}, parked: undefined, changed: false };
    const attrs: Record<string, string | null> = { follow: null, followSpring: null };
    const parked = parkedOf(el);
    for (const k of PLACE) attrs[k] = parked?.[k] ?? null;
    if (!parked) {
      if (!eye || !eye.every(Number.isFinite))
        return { why: `Camera "${el.id}" cannot say where it stands now, so it keeps following; try again at another moment.`, code: 'camera/follow_written' };
      const [x, y, z] = eye.map((n) => `{${+n.toFixed(4)}}`);
      Object.assign(attrs, { x, y, z });
    }
    return { attrs, parked: null, changed: true };
  }
  const want = typeof to === 'string' ? { on: to } : to;
  if (want.on === el.id)
    return { why: `Camera "${el.id}" cannot follow itself. Choose a layer beside it: ${beside.join(', ') || 'none'}.`, code: 'camera/follow_target' };
  if (!beside.includes(want.on))
    return {
      why: `"${want.on}" is not a layer beside Camera "${el.id}": a camera follows a layer of its own container. Choose one of ${beside.join(', ') || 'none'}.`,
      code: 'camera/follow_target',
    };
  for (const [attr, what] of [
    ['parent', 'is carried by a parent'],
    ['orient', 'turns along its own path (orient)'],
  ] as const)
    if (el.attrs[attr] !== undefined)
      return { why: `Camera "${el.id}" ${what}: a camera that follows a layer cannot. Remove ${attr} first, then follow.`, code: 'camera/follow_written' };
  const spring =
    want.bounce !== undefined || want.duration !== undefined
      ? { ...SPRING, ...(was.spring && typeof was.spring !== 'string' ? was.spring : {}), ...pick(want) }
      : null;
  if (spring && !(spring.bounce >= 0 && spring.bounce < 1 && spring.duration > 0 && spring.duration <= 60))
    return { why: 'A follow spring has bounce from 0 to below 1 and duration (seconds) above 0 to 60.', code: 'camera/follow_written' };
  const attrs: Record<string, string | null> = {};
  if (was.on !== want.on) attrs.follow = sourceOf({ kind: 'ref', ids: [want.on], list: false });
  if (spring) {
    // the default is left unwritten
    const src = sameSpring(null, spring) ? null : springSource(spring);
    if ((el.attrs.followSpring ?? null) !== src) attrs.followSpring = src;
  }
  let parked: Record<string, string> | null | undefined;
  if (was.on === null) {
    // the place it had becomes the offset from nothing: park it, so stopping brings it back, and start centred
    const place: Record<string, string> = {};
    for (const k of PLACE) if (el.attrs[k] !== undefined) place[k] = el.attrs[k]!;
    for (const k of PLACE) attrs[k] = null;
    parked = Object.keys(place).length ? place : null;
  }
  if (want.offset) {
    if (!want.offset.every(Number.isFinite) || want.offset.length !== 3)
      return { why: 'An offset is [x, y, z] px from the layer.', code: 'camera/follow_written' };
    if (was.on !== null && el.attrs.position !== undefined)
      return { why: `Camera "${el.id}" writes its offset as position: change it in the file, or as x, y and z.`, code: 'camera/follow_written' };
    if (was.on !== null && PLACE.some((k) => el.attrs[k] !== undefined && kindOf(el.attrs[k]!) === 'expression'))
      return { why: `Camera "${el.id}"'s offset is worked out in the file: change it there.`, code: 'camera/follow_written' };
  }
  const changed = Object.keys(attrs).length > 0 || want.offset !== undefined;
  return { attrs, parked, ...(want.offset ? { offset: want.offset } : {}), changed };
}

function pick(w: { bounce?: number; duration?: number }): Partial<Spring> {
  const out: Partial<Spring> = {};
  if (w.bounce !== undefined) out.bounce = w.bounce;
  if (w.duration !== undefined) out.duration = w.duration;
  return out;
}
