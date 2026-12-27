// @ goes down into a layer (VeReach, 2026-12-19: progressive disclosure): picking, a layer of the composition in front
// that has nodes shows a › on its card, and → opens it: the palette lists its nodes, → on a node its values, ← goes
// back up. A node or a value picked is a mention of the layer that names it (Ref node, param; say-mentions.tsx
// mentionOf: element:<composition>/<layer>#node/<node>[/<param>]), so an agent reads which part of the layer was
// meant. Only what the file open in front holds is opened: its tree is the one the Studio has read.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { holdsNodes, type TsxEl } from '../../core/tsx-tree.ts';
import { scoped } from '../scope';
import { nodeIcon } from './node-look';
import type { El, Entry, Item } from './palette-results';
import { tsxOpen } from './tsx-open';
import { layerAt } from './tsx-pick';

/** Where @ has gone down to: a layer, or one of its nodes. */
type Drill = { el: El; node?: string };
export const drill = scoped<Drill | null>(null);

/** What a layer of the file in front holds that @ can name: its nodes, not its notes, sections or markers. */
const NOT_NODES = new Set(['Note', 'Section', 'Marker']);
/** A node's value is drawn as the graph's value rows are (not an element: elementLook does not name it). */
const VALUE_ICON = 'sliders-horizontal' as const;
/** What a node's values are: every attribute but its wires and id. */
const WIRES = new Set(['in', 'of', 'map', 'id']);

function layerOf(el: El): TsxEl | null {
  const o = tsxOpen();
  return o && o.path === `compositions/${el.composition}.tsx` ? layerAt(o.tree, el.id) : null;
}
const nodesOf = (el: El) => (layerOf(el)?.children ?? []).filter((c) => !NOT_NODES.has(c.tag));
const paramsOf = (n: TsxEl) => Object.keys(n.attrs).filter((a) => !WIRES.has(a));

/** The layers of the composition in TSX open in front, as elements a pick lists first (it has no timeline rows). */
export function frontLayers(): El[] {
  const o = tsxOpen();
  const m = o && /^compositions\/(.+)\.tsx$/.exec(o.path);
  const root = o?.tree.root.find((e) => e.tag === 'Composition');
  if (!m || !root) return [];
  return root.children.filter((e) => e.id && holdsNodes(e)).map((e) => ({ composition: m[1]!, id: e.id, type: e.tag }));
}

/** Whether → opens this card: a layer with nodes, or a node with values. */
export function opens(e: Entry | undefined): boolean {
  if (!e) return false;
  const d = drill();
  if (d && !d.node) return !!e.ref?.node && !e.ref.param && paramsOf(nodesOf(d.el).find((n) => n.id === e.ref!.node) ?? ({ attrs: {} } as TsxEl)).length > 0;
  return !d && !!e.el && nodesOf(e.el).length > 0;
}
/** → on a card that opens. */
export function goIn(e: Entry) {
  const d = drill();
  drill.set(d ? { ...d, node: e.ref!.node } : { el: e.el! });
}
/** ←: up one level; false at the top, where the arrow is the list's. */
export function goOut(): boolean {
  const d = drill();
  if (!d) return false;
  drill.set(d.node ? { el: d.el } : null);
  return true;
}

/** The cards where @ has gone down to, matched by `match` (the palette's own matching). */
export function drillItems(match: (fields: string[]) => boolean): Item[] {
  const d = drill();
  if (!d) return [];
  const { el } = d;
  const layer = el.name ?? el.id;
  const ref = { kind: 'layer' as const, id: el.id, composition: el.composition, ...(el.in ? { scene: el.in } : {}) };
  const entries: Entry[] = d.node
    ? (() => {
        const n = nodesOf(el).find((x) => x.id === d.node);
        return (n ? paramsOf(n) : []).map((p) => ({
          key: `node:${el.composition}/${el.id}/${d.node}/${p}`,
          chip: 'element' as const,
          title: p,
          detail: `${layer} › ${d.node}`,
          fields: [p],
          ref: { ...ref, node: d.node, param: p, label: `${layer} › ${d.node} › ${p}` },
          icon: VALUE_ICON,
        }));
      })()
    : nodesOf(el).map((n) => ({
        key: `node:${el.composition}/${el.id}/${n.id}`,
        chip: 'element' as const,
        title: n.id,
        detail: `${layer} › ${n.tag}`,
        fields: [n.id, n.tag],
        ref: { ...ref, node: n.id, label: `${layer} › ${n.id}` },
        icon: nodeIcon(n) as Entry['icon'],
      }));
  return entries.filter((e) => match(e.fields)).map((entry) => ({ entry, group: 'element' as const }));
}

/** Above the cards while @ is down in a layer: where it is, and ← to go back up. */
export function DrillPath() {
  const d = () => drill()!;
  return (
    <View class="flex-row items-center gap-(--space-2)" testID="palette-drill">
      <Text class="text-(length:--type-label-medium) text-muted-foreground">{[d().el.name ?? d().el.id, ...(d().node ? [d().node!] : [])].join(' › ')}</Text>
      <Text class="text-(length:--type-label-small) text-muted-foreground">{tr('palette.drill_back')}</Text>
    </View>
  );
}
