// Inertia across a hand-off: when something new appears on top of something that is moving and carries on from it
// (a shape that takes over a playhead, a line that grows out of a progress bar), it leaves the way the old one was
// going. Leaving against that motion reads as a jump: the eye was following one direction and the new thing snaps
// back. Positions are taken in the composition's own space, with nested compositions mapped into it.
import { layerProps, layerLive, nestedTime, duration } from './core.ts';
import type { Compiled, CompiledLayer } from './types.ts';

type Place = { x: number; y: number; w: number; h: number; o: number; hidden: boolean };
/** fades: its opacity is keyed (it can appear); moves: it or what holds it is keyed to move. */
type Mover = { id: string; fades: boolean; moves: boolean; at: (t: number) => Place | null };
export type InertiaIssue = { layer: string; from: string; t: number; speed: number; carried: number; turn: number };

const STEP = 1 / 30;
/** The old one must be gone (faded, or clipped away) this soon after the new one appears: it handed over. */
const HANDOVER = 0.6;
const MOVE_PROPS = new Set(['x', 'y', 'z', 'rotate']);
/** How fast the old one must be moving for its direction to count, in px/s at 1080p. */
const MOVING = 80;
/** The new one sets off when it has moved this far (px at 1080p), within SETOFF seconds of appearing. */
const DEPART = 40,
  SETOFF = 0.8;
/** The window that gives the old one's direction: its last moments before the new one appears. */
const LOOK = 0.2;
/** A turn wider than this (degrees) leaves against the motion it took over. */
const AGAINST = 100;
const MAX_NEST = 3;
/** How close to what it covers a moving part of the same composition still counts as what it takes over (px at 1080p). */
const NEAR = 160;

/** Every positioned layer of c (and of the compositions it nests), as a place in c's space over c's time. */
function movers(c: Compiled, depth = 0): Mover[] {
  const out: Mover[] = [];
  for (const g of c.groups)
    for (const l of g.layers) {
      if (l.fixed) continue;
      const own = (t: number) => (layerLive(l, g, t) ? layerProps(l, t - l.start, c) : null);
      const moves = !!l.path?.length || l.anim.some((a) => MOVE_PROPS.has(a.prop));
      out.push({
        id: l.id,
        fades: l.anim.some((a) => a.prop === 'opacity'),
        moves,
        at: (t) => {
          const p = own(t);
          if (!p || p.points) return null;
          const k = Number(p.scale ?? 1) || 1;
          return {
            x: Number(p.x) || 0,
            y: Number(p.y) || 0,
            w: (Number(p.w) || 0) * k,
            h: (Number(p.h) || 0) * k,
            o: Number(p.opacity ?? 1),
            hidden: clipped(p),
          };
        },
      });
      const child = l.type === 'composition' && depth < MAX_NEST ? c.nested?.[String(l.props.composition)] : undefined;
      if (child) out.push(...movers(child, depth + 1).map((m) => nestedMover(m, l, child, own, moves)));
    }
  return out;
}

/** A nested composition's layer placed in the outer space: fitted into the composition layer's box, turned with it. */
function nestedMover(m: Mover, l: CompiledLayer, child: Compiled, own: (t: number) => Record<string, any> | null, moves: boolean): Mover {
  const CW = child.meta.width,
    CH = child.meta.height;
  return {
    id: `${l.id}/${m.id}`,
    fades: m.fades,
    moves: m.moves || moves,
    at: (t) => {
      const p = own(t);
      const ct = p ? nestedTime(p, t - l.start, child) : null;
      const q = ct === null ? null : m.at(ct);
      if (!p || !q) return null;
      const bw = Number(p.w) || CW,
        bh = Number(p.h) || CH,
        fit = String(p.fit || 'contain');
      let sx = bw / CW,
        sy = bh / CH;
      if (fit === 'contain') sx = sy = Math.min(sx, sy);
      if (fit === 'cover') sx = sy = Math.max(sx, sy);
      const k = Number(p.scale ?? 1) || 1,
        r = ((Number(p.rotate) || 0) * Math.PI) / 180;
      const dx = (q.x - CW / 2) * sx * k,
        dy = (q.y - CH / 2) * sy * k;
      return {
        x: (Number(p.x) || 0) + dx * Math.cos(r) - dy * Math.sin(r),
        y: (Number(p.y) || 0) + dx * Math.sin(r) + dy * Math.cos(r),
        w: q.w * sx * k,
        h: q.h * sy * k,
        o: q.o * Number(p.opacity ?? 1),
        hidden: q.hidden || clipped(p),
      };
    },
  };
}

/** Clipped to (next to) nothing: a clip box with no width or height. */
const clipped = (p: Record<string, any>) => (Number(p.clipW) > 0 && Number(p.clipW) < 1) || (Number(p.clipH) > 0 && Number(p.clipH) < 1);
const gone = (q: Place | null) => !q || q.o < 0.5 || q.hidden;
const vel = (m: Mover, a: number, b: number): [number, number] | null => {
  const p = m.at(a),
    q = m.at(b);
  return p && q ? [(q.x - p.x) / (b - a), (q.y - p.y) / (b - a)] : null;
};
const deg = (v: [number, number]) => (Math.atan2(v[1], v[0]) * 180) / Math.PI;

/**
 * Hand-offs that leave against the motion they take over: a layer appears (its opacity rises past half) over another
 * that is moving, and heads off more than AGAINST degrees away from where that one was going.
 */
export function inertiaIssues(c: Compiled): InertiaIssue[] {
  const all = movers(c),
    len = duration(c),
    scale = 1080 / c.meta.height;
  const out: InertiaIssue[] = [];
  for (const b of all) {
    if (!b.fades || !b.moves) continue;
    let was = 0;
    for (let t = 0; t < len; t += STEP) {
      const q = b.at(t);
      const o = q && !q.hidden ? q.o : 0;
      const appears = was < 0.5 && o >= 0.5;
      was = o;
      if (!appears) continue;
      // when it began to appear: where it starts from, and its first moves
      let t0 = t;
      while (t0 - STEP > 0 && (b.at(t0 - STEP)?.o ?? 0) > 0.02 && t - t0 < 0.5) t0 -= STEP;
      // its first move: from where it appears to where it has gone DEPART px (it may ease out of a hold first)
      const pb = b.at(t0);
      if (!pb) continue;
      let vb: [number, number] | null = null;
      for (let u = t0 + STEP; u <= t0 + SETOFF && !vb; u += STEP) {
        const q = b.at(u);
        if (q && Math.hypot(q.x - pb.x, q.y - pb.y) * scale >= DEPART) vb = [(q.x - pb.x) / (u - t0), (q.y - pb.y) / (u - t0)];
      }
      if (!vb) continue;
      const kin = (a: Mover) => a !== b && !a.id.startsWith(b.id + '/') && !b.id.startsWith(a.id + '/');
      const handedOver = (a: Mover) => {
        for (let u = t0 + STEP; u <= t0 + HANDOVER; u += STEP) if (gone(a.at(u))) return true;
        return false;
      };
      // what it takes over: what it covers as it appears and what goes soon after
      const taken = all.filter((a) => {
        const pa = kin(a) ? a.at(t0) : null;
        return pa && !gone(pa) && pa.w > 0 && Math.abs(pb.x - pa.x) <= pa.w / 2 + 12 && Math.abs(pb.y - pa.y) <= (pa.h || 0) / 2 + 12 && handedOver(a);
      });
      if (!taken.length) continue;
      // and the motion it takes over: the fastest of those, or of what moves beside them in the same composition
      const home = (id: string) => id.slice(0, id.lastIndexOf('/') + 1);
      let best: { a: Mover; v: [number, number]; s: number } | null = null;
      for (const a of all) {
        if (!a.moves || !kin(a)) continue;
        const pa = a.at(t0);
        if (!pa || gone(pa)) continue;
        const beside = (h: Mover) => {
          const ph = h.at(t0)!;
          const dx = Math.max(0, Math.abs(pa.x - ph.x) - ph.w / 2),
            dy = Math.max(0, Math.abs(pa.y - ph.y) - (ph.h || 0) / 2);
          return home(h.id) === home(a.id) && Math.hypot(dx, dy) * scale <= NEAR;
        };
        if (!taken.includes(a) && !taken.some(beside)) continue;
        const v = vel(a, Math.max(0, t0 - LOOK), t0);
        const sp = v ? Math.hypot(...v) * scale : 0;
        if (v && sp >= MOVING && (!best || sp > best.s)) best = { a, v, s: sp };
      }
      if (!best) continue;
      const turn = Math.abs(((deg(vb) - deg(best.v) + 540) % 360) - 180);
      if (turn > AGAINST)
        out.push({
          layer: b.id,
          from: best.a.id,
          t: Math.round(t0 * c.meta.fps) / c.meta.fps,
          speed: Math.round(Math.hypot(...vb) * scale),
          carried: Math.round(best.s),
          turn: Math.round(turn),
        });
    }
  }
  return out;
}

/** A speed change sharper than this (px/s per s, at 1080p, in the space the layer moves in) is a jolt, not an ease. */
const JOLT = 500_000,
  JOLT_FAST = 3000;
/**
 * Jolts: moments a moving layer's speed jumps from one frame to the next (a lift, a clamp or a key that kinks its path),
 * where a real thing speeds up and brakes smoothly, like a car. Its own keyed moves only, in the composition's space.
 */
export function joltIssues(c: Compiled): { layer: string; t: number; from: number; to: number }[] {
  const out: { layer: string; t: number; from: number; to: number }[] = [];
  const scale = 1080 / c.meta.height,
    dt = 1 / 60;
  for (const g of c.groups)
    for (const l of g.layers) {
      if (l.fixed || !l.anim.some((a) => MOVE_PROPS.has(a.prop) && a.prop !== 'rotate')) continue;
      // (a move while it cannot be seen is a jump into place, not a jolt)
      const at = (t: number) => {
        const p = layerProps(l, t - l.start, c);
        return [Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0, Number(p.opacity ?? 1)];
      };
      const end = Math.min(l.end, duration(c));
      let a = at(l.start),
        b = at(l.start + dt),
        last = -Infinity;
      for (let t = l.start + 2 * dt; t < end; t += dt) {
        const n = at(t);
        const v0 = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!) / dt,
          v1 = Math.hypot(n[0]! - b[0]!, n[1]! - b[1]!, n[2]! - b[2]!) / dt;
        const seen = Math.min(a[3]!, b[3]!, n[3]!) >= 0.3;
        if (seen && (Math.abs(v1 - v0) / dt) * scale > JOLT && Math.max(v0, v1) * scale > JOLT_FAST && t - last > 0.5) {
          out.push({ layer: l.id, t: Math.round(t * c.meta.fps) / c.meta.fps, from: Math.round(v0 * scale), to: Math.round(v1 * scale) });
          last = t;
        }
        [a, b] = [b, n];
      }
    }
  return out;
}
