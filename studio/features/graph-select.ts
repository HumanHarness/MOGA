// What is picked in a layer's graph beyond one box (graph-view.md "How the graph looks and is handled"; issue 1246):
// Shift on a box adds it, ⌘/Ctrl takes it in or out, a drag on the background draws a box that picks what it touches
// (Shift adds to what was picked). The picked boxes move together, written in one place_nodes. The pick the rest of the
// Studio reads (tsx-picked.ts) stays one node: the box pressed last, so the tab column and the panel follow it.
import { scoped } from '../scope';
import { pickTsx } from './tsx-picked';
import { pickedNode } from './node-pick';
import { selection } from '../store';
import { t as tr } from 'nsh/i18n';
import type { TsxEl } from '../../core/tsx-tree.ts';
import type { MenuEntries } from '../ui/menu';
import { editTsx } from './tsx-open';
import { boxesIn, howOf, rectOf, wireChoices, type Rect } from './graph-gesture';
import type { NodeEdit } from '../../core/node-edits.ts';
import type { Box } from './graph-model';
export { boxesIn, howOf, nextSel, rectOf, wireChoices, type How } from './graph-gesture';

/** The boxes picked in one layer, the pick's own node among them. */
export const graphSel = scoped<{ layer: string; ids: string[] }>({ layer: '', ids: [] });
/** The box drawn by a drag on the background while it is held, in the content's points. */
export const marquee = scoped<{ layer: string; rect: Rect } | null>(null);
/** Space held over the graph, or the hand tool on: a drag on the background pans instead of picking. */
export const graphHand = scoped(false);

/** Whether Space took the hand (let go, it puts it down); a hand taken by the tool's button stays. */
let spaceHand = false;
/** Space over the graph: the hand, as in Figma, while it is held (a second press puts down a hand whose release was not
 * heard). False when the pointer is elsewhere, and Space keeps its own meaning. */
export function spaceOverGraph(over: boolean): boolean {
  if (!over) return false;
  if (spaceHand) {
    spaceHand = false;
    graphHand.set(false);
  } else if (!graphHand()) {
    spaceHand = true;
    graphHand.set(true);
  }
  return true;
}
/** Space let go over the graph: the hand it took is put down. */
export function spaceUpGraph() {
  if (!spaceHand) return;
  spaceHand = false;
  graphHand.set(false);
}

/** The boxes picked in `layer`: the graph's own list while it still holds the pick's node, else that node alone (the
 * pick moved elsewhere, from the tab column or the panel, and the list went with it). */
export function selected(layer: string, node: string | null | undefined): string[] {
  const s = graphSel();
  if (node && s.layer === layer && s.ids.includes(node)) return s.ids;
  return node ? [node] : [];
}

/** The nodes picked together in the selection's layer (the graph's list holding the Studio's pick), none when no node
 * is: what a 批注 or 引用 on the pick is about. */
export function pickedNodes(): string[] {
  const node = pickedNode(),
    layer = selection()?.layer;
  return node && layer ? selected(layer, node) : [];
}

/** `ids` picked in `layer`: the graph's list, and the Studio's pick on `prefer` when it is among them, else the last
 * (the layer itself when none is left). */
export function pickMany(layer: string, ids: string[], prefer?: string) {
  graphSel.set({ layer, ids });
  const node = prefer && ids.includes(prefer) ? prefer : ids[ids.length - 1];
  pickTsx(node ? { kind: 'node', layer, node } : { kind: 'layer', layer });
}

/** The Surface's `select` for a layer's graph: the box drawn picks what it touches, added to what was picked when
 * Shift or ⌘/Ctrl was held as it went down. */
export function marqueeFor(layer: () => string, boxes: () => Box[], node: () => string | null | undefined) {
  let base: string[] = [];
  let a = { x: 0, y: 0 };
  let ids: string[] = [];
  return {
    hand: () => graphHand(),
    from: (at: { x: number; y: number }, keys: Parameters<typeof howOf>[0]) => {
      base = howOf(keys) === 'only' ? [] : selected(layer(), node());
      a = at;
      ids = base;
      marquee.set({ layer: layer(), rect: rectOf(a, a) });
    },
    to: (at: { x: number; y: number }) => {
      const rect = rectOf(a, at);
      marquee.set({ layer: layer(), rect });
      ids = [...base, ...boxesIn(rect, boxes()).filter((id) => !base.includes(id))];
      graphSel.set({ layer: layer(), ids });
    },
    done: (moved: boolean) => {
      marquee.set(null);
      if (moved) pickMany(layer(), ids, node() ?? undefined);
    },
  };
}

/** The output's right-click menu: a row per box that takes it and the input there (a submenu of inputs when it has
 * several); chosen, the wire is written
 * as a drag let go there would write it. A note when nothing takes it. */
export function wireMenu(layer: TsxEl, boxes: Box[], from: string): MenuEntries {
  const choices = wireChoices(layer, boxes, from);
  if (!choices.length) return [{ label: tr('graph.wire_none'), icon: 'unlink', disabled: true, testID: 'graph-wire-none' }];
  const wire = (node: string, p: { port: string; edit: NodeEdit }) => ({
    label: p.port,
    icon: 'link' as const,
    testID: `graph-wire-to-${node}-${p.port}`,
    onSelect: () => void editTsx({ layer: layer.id, edit: p.edit }),
  });
  // a box with one input that takes it is one row ("donut · in"); one with several opens them in a submenu
  return choices.map((c) =>
    c.ports.length === 1
      ? { ...wire(c.node, c.ports[0]!), label: `${c.node} · ${c.ports[0]!.port}`, icon: 'box' as const }
      : { label: c.node, icon: 'box' as const, testID: `graph-wire-to-${c.node}`, submenu: c.ports.map((p) => wire(c.node, p)) },
  );
}
