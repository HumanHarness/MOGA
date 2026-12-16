// One element looked at on its own: a layer's tab (a doc tab named "layer:<composition>#<scene>#<element>", opened by a
// double click on a code layer or any other element). It plays on its own composition with only that element drawn,
// over the element's own stretch, and takes feedback there as the composition's tab does; its source (a code layer's
// page, any other element's JSON) is one press away in the preview's header.
import { untracked } from 'nsh';
import { activeTab, composition, docItem, timeline } from '../store';
import { scoped, scopedComputed, scopeEffect } from '../scope';

export type LayerFocus = { composition: string; scene: string; layer: string };
export const layerFocusOf = (item: string): LayerFocus | null => {
  const m = /^layer:([^#]+)#([^#]*)#(.+)$/.exec(item);
  return m ? { composition: m[1]!, scene: m[2]!, layer: m[3]! } : null;
};
/** The element the tab in front looks at, or null when it is not a layer's tab. */
export const layerFocus = scopedComputed(() => layerFocusOf(docItem()), {
  equals: (a, b) => a?.composition === b?.composition && a?.scene === b?.scene && a?.layer === b?.layer,
});
/** The composition whose direct elements can be selected. A legacy single-element preview has no such list. */
export const openGroup = scopedComputed(() => {
  const f = layerFocus();
  if (!f) return '';
  return timeline()?.compositions?.some((g) => g.id === f.layer) ? f.layer : null;
});
// Siblings keep their place in the document while their timing changes.
export const elementOrder = scopedComputed(() => new Map((timeline()?.elementOrder ?? []).map((id, i) => [id, i])));
export const elementIndex = (id: string) => elementOrder().get(id) ?? Infinity;
export const directElements = scopedComputed(() => {
  const tl = timeline(),
    parent = openGroup();
  if (!tl?.composition || parent === null) return [];
  const groups = (tl.compositions ?? []).filter((g) => g.parent === parent).map((g) => ({ layer: g.id, scene: parent, start: g.start }));
  const layers = tl.tracks.flatMap((t) =>
    t.parts.filter((p) => (p.parent ?? p.scene) === parent).map((p) => ({ layer: p.layer, scene: p.scene, start: p.start })),
  );
  return [...groups, ...layers].sort((a, b) => elementIndex(a.layer) - elementIndex(b.layer));
});
/** The layer's tab shows its source instead of the element playing. */
export const layerSource = scoped(false);
// every layer's tab opens on the element playing
scopeEffect(() => {
  activeTab();
  composition();
  docItem();
  untracked(() => layerSource.set(false));
});
const focusedPart = scopedComputed(() => {
  const f = layerFocus();
  const tl = timeline();
  if (!f || !tl || tl.composition !== f.composition) return null;
  for (const track of tl.tracks) {
    const part = track.parts.find((x) => x.layer === f.layer && (!f.scene || x.scene === f.scene));
    if (part) return { type: track.type, part };
  }
  return null;
});
export const focusedAudio = scopedComputed(() => {
  const item = focusedPart();
  return item?.type === 'audio' ? item.part : null;
});
/** The stretch a layer's tab plays and its timeline covers: the element's own start to end, in composition time. */
export const layerSpan = scopedComputed(
  () => {
    const f = layerFocus();
    // a nested composition's tab plays its own stretch
    const scene = f && timeline()?.compositions?.find((s) => s.id === f.layer);
    if (scene) return { from: scene.start, to: scene.end };
    const p = focusedPart()?.part;
    return p ? { from: p.start, to: p.end } : null;
  },
  { equals: (a, b) => a?.from === b?.from && a?.to === b?.to },
);
