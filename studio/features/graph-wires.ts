import { t as tr } from 'nsh/i18n';
import { token, type CanvasRenderingContext2D } from 'nsh';
import { controls, type XY } from './graph-surface';
import { portAt, type Wire, type PortType, type Box } from './graph-model';
import { TYPE_LABEL } from './node-look';
import type { TsxPick } from './tsx-pick';
import type { linkAsk, Target } from './graph-gesture';
export type LinkDraft = { layer: string; from: string; at: XY; target: Target; ask: ReturnType<typeof linkAsk> };

/** How near (points) a press must come to a wire to pick it. */
const WIRE_HIT = 7;
export const isWire = (p: TsxPick, w: Wire) => p.kind === 'wire' && p.from === w.from && p.to === w.to && p.port === w.port;
export type Curve = { wire: Wire; a: { x: number; y: number }; b: { x: number; y: number }; type: PortType | null };
export function curveOf(w: Wire, boxes: Map<string, Box>): Curve[] {
  const from = boxes.get(w.from);
  const to = boxes.get(w.to);
  if (!from || !to) return [];
  return [{ wire: w, a: portAt(from, null), b: portAt(to, w.port, w.from), type: from.out }];
}
export function pointOn(c: Curve, t: number) {
  const [p0, p1, p2, p3] = controls(c);
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}
export const mid = (c: Curve) => pointOn(c, 0.5);
/** The wire nearest a point, when it passes within `hit` points of it (WIRE_HIT, a press). */
export function nearestWire(curves: Curve[], x: number, y: number, hit = WIRE_HIT): Curve | null {
  let best: Curve | null = null;
  let d = hit;
  for (const c of curves)
    for (let i = 0; i <= 32; i++) {
      const p = pointOn(c, i / 32);
      const e = Math.hypot(p.x - x, p.y - y);
      if (e < d) {
        d = e;
        best = c;
      }
    }
  return best;
}

/** The wire held from an output, to where the hand is: primary over an input that takes it, the error colour over one
 * that does not. */
type Ghost = { a: XY; b: XY; ok: boolean | null };
export function ghostOf(l: LinkDraft | null, boxes: Map<string, Box>): Ghost | null {
  const from = l && boxes.get(l.from);
  if (!l || !from) return null;
  return { a: portAt(from, null), b: l.at, ok: l.ask ? 'edit' in l.ask : null };
}

/** How near (points) a held effect's header must come to a wire for letting it go there to put it in the chain. */
export const DROP_HIT = 18;

export function drawWires(
  cx: CanvasRenderingContext2D,
  curves: Curve[],
  pick: TsxPick,
  ghost: Ghost | null,
  stroke: XY[] | null,
  about: [XY, XY, XY, XY][],
  /** the wire a held effect would go into if let go now */
  drop: Wire | null = null,
) {
  // each note's dashed line to the boxes it is about
  cx.strokeStyle = token('label-amber') as string;
  cx.lineWidth = 1.5;
  cx.setLineDash([4, 4]);
  for (const [p0, p1, p2, p3] of about) {
    cx.beginPath();
    cx.moveTo(p0.x, p0.y);
    cx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
    cx.stroke();
  }
  cx.setLineDash([]);
  for (const c of curves) {
    const into = !!drop && drop.from === c.wire.from && drop.to === c.wire.to && drop.port === c.wire.port;
    const on = into || isWire(pick, c.wire) || (pick.kind === 'node' && (pick.node === c.wire.from || pick.node === c.wire.to));
    const [p0, p1, p2, p3] = controls(c);
    cx.strokeStyle = (into ? token('tertiary') : on ? token('primary') : c.type ? token(`label-${TYPE_LABEL[c.type]}`) : token('muted-foreground')) as string;
    cx.globalAlpha = on ? 1 : 0.75;
    cx.lineWidth = into ? 5 : isWire(pick, c.wire) ? 3.5 : on ? 2.5 : 1.75;
    cx.setLineDash(c.wire.through ? [6, 4] : []);
    cx.beginPath();
    cx.moveTo(p0.x, p0.y);
    cx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
    cx.stroke();
  }
  cx.globalAlpha = 1;
  if (ghost) {
    const [p0, p1, p2, p3] = controls(ghost);
    cx.strokeStyle = (ghost.ok === false ? token('destructive') : token('primary')) as string;
    cx.lineWidth = 2.5;
    cx.setLineDash(ghost.ok ? [] : [4, 4]);
    cx.beginPath();
    cx.moveTo(p0.x, p0.y);
    cx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
    cx.stroke();
  }
  // the cut tool's stroke, as it is drawn
  if (stroke && stroke.length > 1) {
    cx.strokeStyle = token('destructive') as string;
    cx.lineWidth = 2;
    cx.setLineDash([6, 4]);
    cx.beginPath();
    cx.moveTo(stroke[0]!.x, stroke[0]!.y);
    for (const p of stroke.slice(1)) cx.lineTo(p.x, p.y);
    cx.stroke();
  }
  cx.setLineDash([]);
}

/** A value's source as one short line: a string's text, an expression's or a list's own words, cut by the box. */
export function shortSource(src: string) {
  const s = src.trim();
  if (/^"[^"]*"$/.test(s)) return s.slice(1, -1);
  const inner = s.replace(/^\{([\s\S]*)\}$/, '$1').replace(/\s+/g, ' ');
  if (/^\[\s*\{\s*at:/.test(inner)) return tr('graph.keys', { n: (inner.match(/\bat:/g) ?? []).length });
  return inner;
}
