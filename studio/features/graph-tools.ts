// The graph view's tools beyond a press and a drag (graph-view.md "How the graph looks and is handled"): fit what is
// there into view (F), lay it out again (L), and the cut tool (K, or the crumb row's scissors), whose stroke cuts every
// wire it crosses. The keys act on the graph under the pointer; elsewhere they keep their own meaning.
import { signal } from 'nsh';
import type { FrameEdit } from '../../core/node-places.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { scoped } from '../scope';
import { layOut } from './graph-layout';
export { crossed } from './graph-layout';
import { BOX_W, boxHeight, NOTE_H, NOTE_W, type LayerGraph, type Wire } from './graph-model';
import type { ViewCtl } from './graph-surface';
import { unlinkAsk } from './graph-gesture';
import { editTsx, placeTsx, tsxState } from './tsx-open';
import { findLayer } from './tsx-pick';

/** What the graph under the pointer does for F, L, N and Shift+A (a layer's, the node search); null when the pointer is elsewhere. */
export type GraphHere = { fit: () => void; layout: () => void; note: () => void; find?: () => void };
export const graphHere = signal<GraphHere | null>(null);
/** The tool the background drag uses: select (the default) or cut. */
export const graphTool = scoped<'select' | 'cut'>('select');
export const toggleCut = () => graphTool.set(graphTool() === 'cut' ? 'select' : 'cut');

/** F over the graph: everything (or `only`) in view, zoomed to fit, with room round it. */
export function fitView(ctl: ViewCtl, g: LayerGraph, only?: string[]) {
  const boxes = only?.length ? g.boxes.filter((b) => only.includes(b.id)) : g.boxes;
  const rects = [
    ...boxes.map((b) => ({ x: b.x, y: b.y, w: BOX_W, h: boxHeight(b) })),
    ...(only?.length ? [] : g.frames.map((f) => ({ x: f.x, y: f.y - 32, w: f.w, h: f.h + 32 }))),
    ...(only?.length ? [] : g.notes.map((n) => ({ x: n.x, y: n.y, w: NOTE_W, h: NOTE_H }))),
  ];
  if (!rects.length) return;
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.w));
  const y1 = Math.max(...rects.map((r) => r.y + r.h));
  const { width, height } = ctl.size();
  if (!width || !height) return;
  const room = 32;
  ctl.setZoom(Math.min((width - room * 2) / (x1 - x0), (height - room * 2) / (y1 - y0), 1));
  const z = ctl.zoom();
  ctl.setPan({ x: x0 * z - Math.max(room, (width - (x1 - x0) * z) / 2), y: y0 * z - Math.max(room, (height - (y1 - y0) * z) / 2) });
}

/** L over the graph: laid out again (graph-layout.ts) and written with one place_nodes: every box, each group fitted,
 * and each note put above the boxes it is about. */
export function relayout(layer: TsxEl, g: LayerGraph, picked: { frame: string } | { nodes: string[] } | null) {
  const laid = layOut(g.boxes, g.wires, g.frames, picked);
  const frame: FrameEdit[] = laid.frames.map((f) => {
    const was = g.frames.find((x) => x.id === f.id);
    return was && !was.placed ? { add: { id: f.id, title: was.title, x: f.x, y: f.y, w: f.w, h: f.h } } : { resize: f.id, w: f.w, h: f.h, x: f.x, y: f.y };
  });
  const at = { ...laid.at };
  const where = (id: string) => at[id] ?? g.boxes.find((b) => b.id === id);
  const stacked = new Map<string, number>();
  for (const n of g.notes) {
    const held = n.about.map((id) => ({ id, p: where(id) })).filter((x) => x.p && laid.at[x.id]);
    if (!held.length) continue;
    const key = n.about.join(',');
    const k = stacked.get(key) ?? 0;
    stacked.set(key, k + 1);
    const x0 = Math.min(...held.map((x) => x.p!.x));
    const x1 = Math.max(...held.map((x) => x.p!.x + BOX_W));
    at[n.id] = { x: Math.max(0, (x0 + x1) / 2 - NOTE_W / 2), y: Math.max(0, Math.min(...held.map((x) => x.p!.y)) - (NOTE_H + 24) * (k + 1)) };
  }
  if (!Object.keys(at).length && !frame.length) return;
  void placeTsx(layer.id, { at, ...(frame.length ? { frame } : {}) });
}

/** The cut tool's stroke let go: each wire it crossed cut in turn, against the file as each cut left it; a wire written
 * in the file is left, and why is said. Answers how many were cut. */
export async function cutWires(layer: string, wires: Wire[], say: (why: string) => void): Promise<number> {
  let n = 0;
  for (const w of wires) {
    const now = findLayer(tsxState().tree, layer);
    if (!now) break;
    const a = unlinkAsk(now, w);
    if ('why' in a) {
      say(a.why);
      continue;
    }
    if (await editTsx({ layer, edit: a.edit })) n++;
  }
  return n;
}

/** The part of the content in view, in the content's points (a style: left, top, width, height). */
export function viewRect(ctl: ViewCtl) {
  const z = ctl.zoom();
  return { left: ctl.pan().x / z, top: ctl.pan().y / z, width: ctl.size().width / z, height: ctl.size().height / z };
}
/** How far past the view's edges boxes are made, in views: far enough that a pan finds them made, near enough that
 * opening a big graph makes few (each box is dozens of views). */
const NEAR = 0.5;
/** Whether a rect lies within NEAR of a view's width or height of the view `v`; everything does while it has no size. */
export function nearView(v: ReturnType<typeof viewRect>, x: number, y: number, w: number, h: number) {
  if (!v.width || !v.height) return true;
  const mx = v.width * NEAR;
  const my = v.height * NEAR;
  return x + w >= v.left - mx && x <= v.left + v.width + mx && y + h >= v.top - my && y <= v.top + v.height + my;
}
