// What a hand does in the graph view (docs/decisions/nodes.md TB11; formal/graph-held models it): one gesture at a time,
// as a table. A drag on the background draws a box that picks what it touches (with Space held or the hand tool, it
// pans); a box's header held moves the box; an output's dot held draws a wire; a
// frame's title or corner held moves or sizes the frame; with the cut tool, a drag on the background is a stroke that cuts
// every wire it crosses. Each gesture writes at most once, as the hand lets go, and only
// when it changed something: a box's place (place_nodes), a wire (write_tsx_nodes link, or Draw's list), a frame
// (place_nodes frame). A wire over an input that does not take it is refused before it is let go, said beside the
// pointer, and writes nothing. Pure: graph-view.tsx draws and sends.
import { machine } from '../../core/machine.ts';
import { layerRef as refOf } from '../../core/tsx-values.ts';
import { chainAfter, graphOf, linkNodes, pictureOf, setDrawn, wired, type NodeEdit } from '../../core/node-edits.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { BOX_W, boxHeight, portAt, ROW_H, type Box } from './graph-model.ts';

export type Gesture = 'idle' | 'panning' | 'moving' | 'linking' | 'framing' | 'cutting' | 'selecting';

/** Escape can arrive before the responder's last move and release. Only the first finish counts. */
export function dragSession(bind: (cancel: () => void) => () => void, finish: (cancelled: boolean) => void) {
  let unbind: (() => void) | undefined;
  function stop(cancelled: boolean) {
    if (!unbind) return;
    unbind();
    unbind = undefined;
    finish(cancelled);
  }
  const cancel = () => stop(true);
  return {
    start: () => {
      unbind ??= bind(cancel);
    },
    active: () => !!unbind,
    release: () => stop(false),
    cancel,
  };
}

/** Where a gesture may go: a gesture moves itself, then ends; another starts only from idle. */
export const GESTURE = {
  idle: ['panning', 'moving', 'linking', 'framing', 'cutting', 'selecting'],
  panning: ['panning', 'idle'],
  moving: ['moving', 'idle'],
  linking: ['linking', 'idle'],
  framing: ['framing', 'idle'],
  cutting: ['cutting', 'idle'],
  selecting: ['selecting', 'idle'],
} as const satisfies Record<Gesture, readonly Gesture[]>;

export const gestures = (log?: (msg: string) => void) => machine('graph gesture', GESTURE, log);

/** Where a wire held from `from` is over: a node's input port, or nothing. */
export type Target = { node: string; port: string } | null;

/** What letting a wire go over `t` writes: the edit, or why not (nothing is written). Draw's `in` adds `from` to its
 * list; a path operation's or a layout's `in` takes it (link_nodes); the other inputs are written in the file. */
export function linkAsk(layer: TsxEl, from: string, t: Target): { edit: NodeEdit } | { why: string } | null {
  if (!t) return null;
  const to = wired(layer).children.find((c) => c.id === t.node);
  if (!to) return { why: `\`${t.node}\` is gone` };
  if (to.tag === 'Draw' && t.port === 'in') {
    const w = setDrawn(layer, from, true);
    return w.ok ? { edit: { edit: 'drawn', node: from, drawn: true } } : { why: w.why };
  }
  if (t.port !== 'in' || to.tag === 'Output') return { why: `\`${t.node}\`'s ${t.port} is written in the file` };
  const w = linkNodes(layer, from, t.node);
  return w.ok ? { edit: { edit: 'link', from, to: t.node } } : { why: w.why };
}

/** What cutting a wire writes: taken out of Draw's list, or out of what takes it. */
export function unlinkAsk(layer: TsxEl, w: { from: string; to: string; port: string }): { edit: NodeEdit } | { why: string } {
  const to = wired(layer).children.find((c) => c.id === w.to);
  if (to?.tag === 'Draw') return { edit: { edit: 'drawn', node: w.from, drawn: false } };
  if (w.port !== 'in' || to?.tag === 'Output') return { why: `\`${w.to}\`'s ${w.port} is written in the file` };
  return { edit: { edit: 'unlink', from: w.from, to: w.to } };
}

/** What letting a held effect's box go over wire `w` writes: the effect moved into the chain there, after the picture
 * the wire comes from (Blender and Nuke splice a node dropped on a wire the same way). Only a wire of the chain from
 * the layer's picture to Output takes one, and not a wire into or out of the effect itself; null when this wire takes none. */
export function insertAsk(layer: TsxEl, node: string, w: { from: string; to: string; port: string }): { edit: NodeEdit } | null {
  const g = graphOf(layer);
  if (w.port !== 'in' || w.from === node || w.to === node || !g.effects.some((e) => e.id === node)) return null;
  const pictures = new Set([pictureOf(layer, g), ...g.effects.map((e) => e.id)]);
  const takers = new Set([g.output?.id, ...g.effects.map((e) => e.id)]);
  if (!pictures.has(w.from) || !takers.has(w.to)) return null;
  return chainAfter(layer, node, w.from).ok ? { edit: { edit: 'order', node, after: w.from } } : null;
}

/** Whether a new effect let go over wire `w` goes into the chain there, after the picture the wire comes from: a wire
 * of the chain from Draw to Output (an effect card carried from the palette, graph-effect-drop.ts). */
export function spliceFits(layer: TsxEl, w: { from: string; to: string; port: string }): boolean {
  const g = graphOf(layer);
  const pictures = new Set([pictureOf(layer, g), ...g.effects.map((e) => e.id)]);
  const takers = new Set([g.output?.id, ...g.effects.map((e) => e.id)]);
  return w.port === 'in' && pictures.has(w.from) && takers.has(w.to);
}

/** A box held and moved by (dx, dy) from where it was, kept on the canvas's own grid of whole points. */
export const movedTo = (at: { x: number; y: number }, dx: number, dy: number) => ({
  x: Math.max(0, Math.round(at.x + dx)),
  y: Math.max(0, Math.round(at.y + dy)),
});

/** Near an edge of the view while a hand holds something: how far to pan this frame, so a drag past the edge goes on. */
export function edgePan(p: { x: number; y: number }, size: { width: number; height: number }, band = 28, speed = 12) {
  const one = (v: number, max: number) => (v < band ? -speed * (1 - v / band) : v > max - band ? speed * (1 - (max - v) / band) : 0);
  return { x: Math.round(one(p.x, size.width)), y: Math.round(one(p.y, size.height)) };
}

/** The kinds the add menu offers: what a layer draws on its own, and, with a node picked, what takes it. */
export const ADD_ALONE = ['Rect', 'Ellipse', 'Star', 'Polygon', 'Text'] as const;
export const ADD_TAKING = ['Union', 'Repeat', 'Row', 'Column'] as const;
/** The values a new node starts with, so it draws at once. */
export const STARTS: Record<string, Record<string, string>> = {
  Rect: { w: '{160}', h: '{100}', fill: '"{md.sys.color.primary-container}"' },
  Ellipse: { w: '{100}', h: '{100}', fill: '"{md.sys.color.primary-container}"' },
  Star: { points: '{5}', radius: '{60}', inner: '{0.5}', fill: '"{md.sys.color.tertiary}"' },
  Polygon: { sides: '{6}', radius: '{60}', fill: '"{md.sys.color.primary-container}"' },
  Text: { text: '"Text"', size: '{48}', color: '"{md.sys.color.on-surface}"' },
  Union: { fill: '"{md.sys.color.primary-container}"' },
  Repeat: { count: '{3}', gap: '{40}' },
  Row: { gap: '{16}' },
  Column: { gap: '{16}' },
  Path: { d: '"M -80 0 C -40 -60 40 60 80 0"', stroke: '"{md.sys.color.primary}"', strokeWidth: '{6}' },
  Morph: { progress: '{0.5}', fill: '"{md.sys.color.primary-container}"' },
  Outline: { fill: '"{md.sys.color.primary}"' },
  Trim: { end: '{0.6}', stroke: '"{md.sys.color.primary}"', strokeWidth: '{6}' },
  Emitter: { rate: '{20}', speed: '{120}', life: '{2}' },
  Solver: { gravity: '{200}' },
  // effects start where a change shows at once and can be tuned down
  Blur: { radius: '{8}' },
  Glow: { radius: '{16}', opacity: '{0.6}' },
  Shadow: { blur: '{16}', y: '{8}', opacity: '{0.4}' },
  Grade: { contrast: '{0.1}', saturation: '{1.1}' },
};

/** A new node's id: its kind's name with the next free number (`rect1`, `rect2`), as graph-view.md says. */
export function newId(kind: string, taken: Iterable<string>) {
  const have = new Set(taken);
  const base = kind.toLowerCase();
  for (let n = 1; ; n++) if (!have.has(`${base}${n}`)) return `${base}${n}`;
}

// ---------------------------------------------------------------- the composition's graph

/** The layer attributes a wire drawn between two layers' boxes writes: `to` follows `from` (parent), or `to` shows only
 * where `from` is (matte). */
export const COMP_ATTRS = ['parent', 'matte'] as const;
export type CompAttr = (typeof COMP_ATTRS)[number];

/** What a wire let go from layer `from` onto layer `to` as `attr` writes (set_tsx_attr on `to`), or why not. A parent
 * that would follow itself round (a loop of parents) is refused; a matte replaces the one `to` had, said. */
export function compLinkAsk(
  layers: TsxEl[],
  from: string,
  to: string,
  attr: CompAttr,
): { set: { element: string; attr: string; value: string }; replaces?: string } | { why: string } {
  const a = layers.find((l) => l.id === from);
  const b = layers.find((l) => l.id === to);
  if (!a || !b) return { why: `\`${a ? to : from}\` is gone` };
  if (from === to) return { why: 'a layer does not take itself' };
  const now = refOf(b.attrs[attr]);
  if (now === from) return { why: `\`${to}\`'s ${attr} is already \`${from}\`` };
  if (attr === 'parent') {
    // follow from's parents up: reaching `to` would make a loop
    const seen = new Set<string>();
    for (let at: string | undefined = from; at && !seen.has(at); at = refOf(layers.find((l) => l.id === at)?.attrs.parent)) {
      if (at === to) return { why: `\`${from}\` already follows \`${to}\`: the parents would loop` };
      seen.add(at);
    }
  } else if (refOf(a.attrs.matte) === to) return { why: `\`${to}\` is already \`${from}\`'s matte` };
  return { set: { element: to, attr, value: `{ref("${from}")}` }, ...(now ? { replaces: now } : {}) };
}

/** A layer's parent or matte chosen from its box's dropdown instead of drawn as a wire: 无 and every other layer, each
 * with what choosing it writes (set_tsx_attr on `to`) or why not, and which one it is now (choosing that writes nothing). */
export function compChoices(
  layers: TsxEl[],
  to: string,
  attr: CompAttr,
): { from: string | null; now: boolean; set?: { element: string; attr: string; value: string | null }; why?: string }[] {
  const b = layers.find((l) => l.id === to);
  const now = refOf(b?.attrs[attr]) ?? null;
  const none = { from: null, now: now === null, ...(now === null ? {} : { set: { element: to, attr, value: null } }) };
  return [
    none,
    ...layers
      .filter((l) => l.id !== to)
      .map((l) => {
        if (l.id === now) return { from: l.id, now: true };
        const a = compLinkAsk(layers, l.id, to, attr);
        return 'set' in a ? { from: l.id, now: false, set: a.set } : { from: l.id, now: false, why: a.why };
      }),
  ];
}

/** What cutting a wire of the composition's graph writes: a parent or a matte taken away; any other reference (a
 * `prop` in an expression, an adjustment's `to`, a sound's `level`) is written where it is. */
export function compUnlinkAsk(w: { from: string; to: string; attr: string }): { set: { element: string; attr: string; value: null } } | { why: string } {
  if (w.attr === 'parent' || w.attr === 'matte') return { set: { element: w.to, attr: w.attr, value: null } };
  return { why: `\`${w.to}\`'s ${w.attr} is written in the file` };
}

type XY = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };

/** How a press changes what is picked: alone (nothing held), added (Shift), or taken in or out (⌘/Ctrl). */
export type How = 'only' | 'add' | 'toggle';
export const howOf = (m: { shift?: boolean; platform?: boolean; control?: boolean } | undefined): How =>
  m?.platform || m?.control ? 'toggle' : m?.shift ? 'add' : 'only';

/** What is picked after `id` is pressed `how`. */
export function nextSel(was: string[], id: string, how: How): string[] {
  if (how === 'only') return [id];
  if (was.includes(id)) return how === 'add' ? was : was.filter((x) => x !== id);
  return [...was, id];
}

/** The rectangle between two corners, either way round. */
export const rectOf = (a: XY, b: XY): Rect => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });

/** The layers of the composition's graph a drawn rectangle touches (each box `w` by `h`). */
export const compBoxesIn = (r: Rect, boxes: { id: string; x: number; y: number }[], w: number, h: number): string[] =>
  boxes.filter((b) => b.x < r.x + r.w && b.x + w > r.x && b.y < r.y + r.h && b.y + h > r.y).map((b) => b.id);

/** The boxes a drawn rectangle touches. */
export function boxesIn(r: Rect, boxes: Box[]): string[] {
  return boxes.filter((b) => b.x < r.x + r.w && b.x + BOX_W > r.x && b.y < r.y + r.h && b.y + boxHeight(b) > r.y).map((b) => b.id);
}

/** Right-click on an output: each box that takes it, and in it each input that does, with the edit letting a wire go
 * there would send. Boxes that take nothing from it are left out. */
export function wireChoices(layer: TsxEl, boxes: Box[], from: string): { node: string; ports: { port: string; edit: NodeEdit }[] }[] {
  return boxes
    .filter((b) => b.id !== from)
    .map((b) => ({
      node: b.id,
      ports: b.ports.flatMap((p) => {
        const a = linkAsk(layer, from, { node: b.id, port: p.name });
        return a && 'edit' in a ? [{ port: p.name, edit: a.edit }] : [];
      }),
    }))
    .filter((c) => c.ports.length > 0);
}

/** The input a wire held at `at` is over: a port's row of a box (its first input when over the box elsewhere), not the
 * box it comes from. `hit` is how far left of a box a hand still counts, the reach of an output's dot. */
export function targetAt(boxes: Box[], from: string, at: { x: number; y: number }, hit: number): Target {
  for (const b of boxes) {
    if (b.id === from || at.x < b.x - hit || at.x > b.x + BOX_W || at.y < b.y || at.y > b.y + boxHeight(b)) continue;
    for (const p of b.ports) {
      if (p.through) continue;
      if (Math.abs(portAt(b, p.name).y - at.y) <= ROW_H / 2) return { node: b.id, port: p.name };
    }
    return { node: b.id, port: 'in' };
  }
  return null;
}
