// Which rows of the layers panel are open (tsx-nodes.tsx), by file: a layer's nodes, a row's values, the composition's own
// controls. An element opened from the graph or the palette is opened here too. An element's own tab keeps its own, so
// what it opens leaves the composition's rows as they were.
import { scoped, scopedComputed } from '../scope';
import { activeTab } from '../store';
import { tsxOpen } from './tsx-open';

const files = scoped<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
const empty = new Set<string>();
const path = () => {
  const only = activeTab()?.only;
  return (tsxOpen()?.path ?? '') + (only ? '#' + only : '');
};
export const opened = scopedComputed(() => files().get(path()) ?? empty);
export const remember = (next: Set<string>) => files.set(new Map(files()).set(path(), next));
export const groupKey = (layer: string) => 'properties:' + layer;
export function toggle(key: string) {
  const next = new Set(opened());
  if (!next.delete(key)) next.add(key);
  remember(next);
}
export function revealAttribute(layer: string) {
  remember(new Set([...opened(), groupKey(layer)]));
}
export function reveal(layer: string, node?: string, properties = false) {
  const next = new Set(opened());
  next.add(layer);
  if (node) next.add(layer + '/' + node);
  else if (properties) next.add(groupKey(layer));
  remember(next);
}
