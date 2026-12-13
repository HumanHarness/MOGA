// The graph view's tools beyond a press and a drag (graph-view.md "How the graph looks and is handled"): fit what is
// there into view (F), lay it out again (L), and the cut tool (K, or the crumb row's scissors), whose stroke cuts every
// wire it crosses. The keys act on the graph under the pointer; elsewhere they keep their own meaning.
import { signal } from 'nsh';
import type { FrameEdit } from '../../core/node-places.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { scoped } from '../scope';
import { layOut } from './graph-layout';
export { crossed } from './graph-layout';
import { BOX_W, boxHeight, type LayerGraph, type Wire } from './graph-model';
import type { ViewCtl } from './graph-surface';
import { unlinkAsk } from './graph-gesture';
import { editTsx, placeTsx, tsxState } from './tsx-open';
import { findLayer } from './tsx-pick';

/** What the graph under the pointer does for F and L; null when the pointer is elsewhere. */
export type GraphHere = { fit: () => void; layout: () => void };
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

/** L over the graph: laid out again (graph-layout.ts) and written with one place_nodes: every box, each group fitted. */
export function relayout(layer: TsxEl, g: LayerGraph, picked: { frame: string } | { nodes: string[] } | null) {
  const laid = layOut(g.boxes, g.wires, g.frames, picked);
  const frame: FrameEdit[] = laid.frames.map((f) => ({ resize: f.id, w: f.w, h: f.h, x: f.x, y: f.y }));
  if (!Object.keys(laid.at).length && !frame.length) return;
  void placeTsx(layer.id, { at: laid.at, ...(frame.length ? { frame } : {}) });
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
