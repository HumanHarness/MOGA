// The seam between MOGA's document and a native painter: a composition, compiled by MOGA's own core, read at a frame
// into a flat list of draw ops in world pixels. The core decides every value (keyframes, eases, tokens, groups); the
// painter only draws. What a tracer does not cover yet is listed in `skipped`, so a parity check knows what to mask.
//   node display-list.ts <project dir> <composition> <from frame> <to frame>   → one JSON line per frame on stdout
import { Project } from '../../../ops/project.ts';
import { groupsAt, layerLive, resolve } from '../../../core/core.ts';
import { propsOf } from '../../../runtime/props.ts';
import { kindPath } from '../../../core/shapes.ts';
import type { Compiled, CompiledGroup, CompiledLayer } from '../../../core/types.ts';

export type Op =
  | { k: 'fill'; color: string }
  | {
      k: 'box';
      clip?: Clip;
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      rotate: number;
      scale: number;
      opacity: number;
      fill?: string;
      radius: number;
      stroke?: string;
      strokeWidth: number;
      shadow: boolean;
    }
  | {
      k: 'path';
      clip?: Clip;
      draw?: number;
      drawStart?: number;
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      rotate: number;
      scale: number;
      opacity: number;
      d: string;
      fill?: string;
      stroke?: string;
      strokeWidth: number;
    };
/** A world-space rounded box the element shows only inside (clipX, clipY: its centre; clipW, clipH, clipR). */
export type Clip = { x: number; y: number; w: number; h: number; r: number };
export type Frame = { frame: number; width: number; height: number; ops: Op[]; skipped: { id: string; type: string }[] };

const none = (c: unknown) => !c || c === 'none' || c === 'transparent';

export function frameAt(c: Compiled, frame: number, theme = c.meta.theme || 'light'): Frame {
  const t = frame / c.meta.fps;
  const ops: Op[] = [],
    skipped: Frame['skipped'] = [];
  const bg = resolve(c.meta.background, c.tokens, theme);
  if (!none(bg)) ops.push({ k: 'fill', color: String(bg) });
  const live = groupsAt(c, t);
  const byId = new Map(live.map((l) => [l.group.id, l]));
  const paintGroup = (g: CompiledGroup, lt: number) => {
    if (!none(g.background) && g.parent !== null) ops.push({ k: 'fill', color: String(resolve(g.background, c.tokens, theme)) });
    for (const ch of g.children) {
      if (ch.group) {
        const sub = byId.get(ch.group);
        if (sub) paintGroup(sub.group, sub.lt);
        continue;
      }
      const l = g.layers.find((x) => x.id === ch.layer) as CompiledLayer | undefined;
      if (!l || !layerLive(l, g, t)) continue;
      paintLayer(l, t - l.start);
    }
  };
  const paintLayer = (l: CompiledLayer, lt: number) => {
    const p = propsOf(l, lt, c, theme);
    const base = {
      id: l.id,
      x: +p.x || 0,
      y: +p.y || 0,
      w: +p.w || 0,
      h: +p.h || 0,
      rotate: +p.rotate || 0,
      scale: p.scale ?? 1,
      opacity: Math.min(1, Math.max(0, p.opacity ?? 1)),
    };
    if (base.opacity <= 0) return;
    const clip = p.clipW && p.clipH ? { clip: { x: +p.clipX || 0, y: +p.clipY || 0, w: +p.clipW, h: +p.clipH, r: +p.clipR || 0 } } : {};
    if (l.type === 'shape' || l.type === 'rect') {
      const d = kindPath(p, base.w, base.h) ?? (typeof p.d === 'string' ? p.d : null);
      if (d)
        ops.push({
          k: 'path',
          ...base,
          ...clip,
          d,
          draw: p.draw === undefined ? undefined : +p.draw,
          drawStart: +p.drawStart || 0,
          fill: none(p.fill) ? undefined : p.fill,
          stroke: none(p.stroke) ? undefined : p.stroke,
          strokeWidth: p.strokeWidth ?? 8,
        });
      else
        ops.push({
          k: 'box',
          ...base,
          ...clip,
          fill: none(p.fill) ? undefined : p.fill,
          radius: +p.radius || 0,
          stroke: none(p.stroke) ? undefined : p.stroke,
          strokeWidth: p.strokeWidth ?? 2,
          shadow: !!p.shadow,
        });
      return;
    }
    skipped.push({ id: l.id, type: l.type });
  };
  const root = live.find((l) => l.group.parent === null);
  if (root) paintGroup(root.group, root.lt);
  return { frame, width: c.meta.width, height: c.meta.height, ops, skipped };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [dir, composition, from = '0', to = from] = process.argv.slice(2);
  const c = new Project(dir!).compiled({ composition: composition! });
  for (let f = +from; f <= +to; f++) process.stdout.write(JSON.stringify(frameAt(c, f)) + '\n');
}
