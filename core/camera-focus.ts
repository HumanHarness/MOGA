// A Camera's focus as the Studio, agents and MCP read and switch it (docs/decisions/camera.md §4b; issue 2001). The
// engine takes either `focusOn={ref("id")}` (the subject's distance along this camera's own view axis, every frame) or
// `focusDistance` (px, a number, keys or an expression), never both, and with neither the plane drawn at life size
// (`lens`). Switching to a subject must not lose a distance that was keyed or worked out, and the file must compile at
// every step, so the distance is parked, whole, in a comment line right above the camera, and comes back as written when
// the subject is cleared. Pure: ops/registry/tsx-camera-focus.ts reads the file and writes the tree this answers. Modelled in
// formal/camera-focus.
import type { TsxEl } from './tsx-tree.ts';
import { layerRef, valueOf } from './tsx-values.ts';

/** How a distance is written: not at all (the lens), one number, keyframes (some may be live), or worked out. */
export type DistanceKind = 'lens' | 'number' | 'keys' | 'expression';
/** A camera's focus as written. `parked` is the distance kept while a subject is followed. */
export type Focus = { on: string | null; distance: DistanceKind; parked: DistanceKind | null };

const PARKED = 'moga-parked focusDistance ';

export function distanceKind(src: string | undefined): DistanceKind {
  if (src === undefined) return 'lens';
  const v = valueOf(src);
  return v.kind === 'number' ? 'number' : v.kind === 'keys' ? 'keys' : 'expression';
}

/** The source of a parked distance in a camera's comment lines, or null. */
export function parkedOf(el: TsxEl): string | null {
  const line = el.lead?.find((l) => l.startsWith(PARKED));
  if (!line) return null;
  try {
    const src = JSON.parse(line.slice(PARKED.length)) as unknown;
    return typeof src === 'string' ? src : null;
  } catch {
    return null;
  }
}

/** Its comment lines with `src` parked, or with none parked (null). A comment never holds its own end. */
export function withParked(lead: string[] | undefined, src: string | null): string[] | undefined {
  const rest = (lead ?? []).filter((l) => !l.startsWith(PARKED));
  const out = src === null ? rest : [...rest, PARKED + JSON.stringify(src).replaceAll('*/', '*\\/')];
  return out.length ? out : undefined;
}

export function focusOf(el: TsxEl): Focus {
  const parked = parkedOf(el);
  return {
    on: el.attrs.focusOn === undefined ? null : (layerRef(el.attrs.focusOn) ?? null),
    distance: distanceKind(el.attrs.focusDistance),
    parked: parked === null ? null : distanceKind(parked),
  };
}

/** The ids a camera among `siblings` may follow, as the engine finds them: the layers of its container and of the
 * groups in it (engine/format/src/format.rs check_focus), never itself or a sound. */
export function focusable(siblings: TsxEl[], camera: string): string[] {
  return siblings.flatMap((e) => (e.id === camera || e.tag === 'Audio' ? [] : [e.id, ...(e.tag === 'Group' ? focusable(e.children, camera) : [])]));
}

/** What a focus change asks for: follow a subject (its id), stop following (null), or a distance in px. */
export type FocusTo = string | null | number;

/** The steps of a switch, all written as one change: attributes set or removed, the parked line, and a distance to
 * key at the moment (`key`, set where it rests when not keyed). A refusal says why and what to do instead. */
export type FocusPlan =
  | { attrs: Record<string, string | null>; parked: string | null; key?: number; changed: boolean }
  | { why: string; code: 'camera/focus_target' | 'camera/focus_written' };

/** The switch from `el`'s focus to `to`. `beside`: the ids of the layers in its container (a subject is one of them);
 * `now`: the distance it resolves to at the moment, which a subject cleared with nothing parked keeps, so the frame
 * at the playhead does not change. */
export function focusPlan(el: TsxEl, to: FocusTo, beside: string[], now: number | null): FocusPlan {
  const was = focusOf(el);
  const parked = parkedOf(el);
  const distance = el.attrs.focusDistance;
  if (typeof to === 'string') {
    if (to === el.id)
      return { why: `Camera "${el.id}" cannot focus on itself. Choose a layer beside it: ${beside.join(', ') || 'none'}.`, code: 'camera/focus_target' };
    if (!beside.includes(to))
      return {
        why: `"${to}" is not a layer beside Camera "${el.id}": a camera focuses on a layer of its own container. Choose one of ${beside.join(', ') || 'none'}.`,
        code: 'camera/focus_target',
      };
    if (was.on === to) return { attrs: {}, parked, changed: false };
    // a distance written while following would be refused by the compiler: park it whole, unless one is already
    return {
      attrs: { focusOn: `{ref(${JSON.stringify(to)})}`, focusDistance: null },
      parked: distance !== undefined ? distance : parked,
      changed: true,
    };
  }
  // back to a distance: what was parked comes back as written
  const base = was.on !== null ? (parked ?? undefined) : distance;
  const attrs: Record<string, string | null> = was.on !== null ? { focusOn: null, focusDistance: base ?? null } : {};
  if (to === null) {
    if (was.on === null) return { attrs: {}, parked, changed: false };
    if (base === undefined && now !== null && Number.isFinite(now) && now > 0) attrs.focusDistance = `{${+now.toFixed(4)}}`;
    return { attrs, parked: null, changed: true };
  }
  if (!(to >= 0) || !Number.isFinite(to)) return { why: 'A focus distance is a number of px from the eye, 0 or more.', code: 'camera/focus_written' };
  if (distanceKind(base) === 'expression')
    return {
      why: `Camera "${el.id}"'s focusDistance is worked out in the file (${was.on !== null ? 'parked while it follows a subject' : 'an expression'}): ${
        was.on !== null ? 'clear the subject (focus null) to bring it back, then ' : ''
      }change it in the file or bake it to keys.`,
      code: 'camera/focus_written',
    };
  return { attrs: { ...attrs, ...(base === undefined ? { focusDistance: null } : {}) }, parked: null, key: to, changed: true };
}
