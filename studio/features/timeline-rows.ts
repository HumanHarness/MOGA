// The timeline's rows and what of them is picked: one row per nested composition (a group), open or closed, a row per
// element in an open one, then the tracks; whether a block is the selection (whole or part of its time), and the block
// a note about an element sits on. Split from timeline.tsx.
import { iconOfComposition, labelOf, type CompositionIcon, type Label } from '../ui/labels';
import { Storage, untracked } from 'nsh';
import { type Timeline } from '../api';
import { selection, timeline } from '../store';
import { layerFocus } from './layer-focus';
import { picksOf } from './feedback';
import { here, scoped, scopedComputed, scopeEffect } from '../scope';

/** The element is the selection: all of it (filled) or part of its time (filled stretch inside it). */
export const picked = (p: { scene: string; layer: string; start?: number; end?: number }) => {
  const s = selection();
  // several elements (Shift, or a brush across tracks): each of them, in its own scene
  if (s?.picks && (s.scope === 'range' || (s.scope === 'layer' && s.picks.length > 1))) return s.picks.some((k) => k.scene === p.scene && k.layer === p.layer);
  if (s?.scope === 'layer' && s.layers) return s.scene === p.scene && s.layers.includes(p.layer);
  // a circled region over a stretch: the elements in it on any frame of it, where their time meets the stretch
  if (s?.scope === 'frame' && s.region && s.layers?.includes(p.layer)) {
    const from = s.from ?? s.t ?? 0,
      to = s.to ?? from;
    return p.start === undefined || p.end === undefined || (p.start <= to + 1e-3 && p.end >= from - 1e-3);
  }
  return !!s && s.scope === 'layer' && s.scene === p.scene && s.layer === p.layer && !partial(p);
};
export const partial = (p: { scene: string; layer: string; start?: number; end?: number }) => {
  const s = selection();
  if (
    p.start === undefined ||
    p.end === undefined ||
    !s ||
    s.scope !== 'layer' ||
    s.layers ||
    s.scene !== p.scene ||
    s.layer !== p.layer ||
    s.from === undefined
  )
    return false;
  return s.from > p.start + 1e-3 || (s.to ?? s.from) < p.end - 1e-3;
};

export type Block = Timeline['tracks'][number]['parts'][number];
/** The block a note about one element sits on: that element's block in its scene, the one under its moment if several. */
export function homeOf(tl: Timeline, scene: string | undefined, layer: string | undefined, t?: number): { track: number; part: Block } | null {
  if (!layer) return null;
  let found: { track: number; part: Block } | null = null;
  tl.tracks.forEach((tr, i) =>
    tr.parts.forEach((p) => {
      if (p.layer !== layer || (scene && p.scene !== scene)) return;
      const under = t !== undefined && p.start <= t + 1e-6 && t < p.end;
      if (!found || under) found = { track: i, part: p };
    }),
  );
  return found;
}
// ---- groups: one row per composition nested in this one (a group), closed until opened; open, a row per element in
// it under it, as tall as the group's. Elements outside every group have rows of their own at the top.
export type Row =
  | { kind: 'group'; id: string; start: number; end: number; parts: Block[]; open: boolean; label: Label; icon: CompositionIcon }
  | { kind: 'track'; t: Timeline['tracks'][number]; group: string };
/** The groups shown open (ids), or every one (`*`: `moga.timeline.open` = `*` opens them all, as the tests do). */
export const openGroups = scoped<ReadonlySet<string> | '*'>(new Set<string>());
export const firstWin = here();
void Storage.getItem('moga.timeline.open')
  .catch(() => null)
  .then((v) => v === '*' && openGroups.of(firstWin).set('*'));
export const isOpen = (g: string) => {
  const o = openGroups();
  return o === '*' || o.has(g);
};
export function toggleGroup(g: string) {
  const o = openGroups();
  const all = new Set(o === '*' ? (timeline()?.scenes ?? []).map((s) => s.id) : o);
  if (all.has(g)) all.delete(g);
  else all.add(g);
  openGroups.set(all);
}
export const openGroup = (g: string) => !isOpen(g) && toggleGroup(g);
export function rowsOf(tl: Timeline, open: (g: string) => boolean): Row[] {
  const groups = tl.scenes.filter((s) => s.id !== '');
  const ids = new Set(groups.map((g) => g.id));
  const inGroup = (g: string) =>
    tl.tracks.map((t) => ({ ...t, parts: t.parts.filter((p) => p.scene === g && !(g === '' && ids.has(p.layer))) })).filter((t) => t.parts.length);
  const out: Row[] = inGroup('').map((t) => ({ kind: 'track', t, group: '' }));
  for (const g of groups) {
    const ts = inGroup(g.id);
    out.push({
      kind: 'group',
      id: g.id,
      start: g.start,
      end: g.end,
      parts: ts.flatMap((t) => t.parts),
      open: open(g.id),
      label: labelOf(g.label),
      icon: iconOfComposition(g.icon),
    });
    if (open(g.id)) for (const t of ts) out.push({ kind: 'track', t, group: g.id });
  }
  return out;
}
export const partsOf = (r: Row) => (r.kind === 'group' ? r.parts : r.t.parts);
/** The rows drawn now, in order: what a brush across rows takes elements from. */
export const shownRows = scopedComputed(() => {
  const t = timeline();
  if (!t) return [];
  // a layer's tab: the one row of its element, nothing else
  const f = layerFocus();
  if (f) return focusRows(t, f.scene, f.layer);
  return rowsOf(t, isOpen);
});
/** The row of one element alone: its track, holding only its own block (the same block, so what was said sits on it). */
export function focusRows(tl: Timeline, scene: string, layer: string): Row[] {
  return tl.tracks
    .map((t) => ({ ...t, parts: t.parts.filter((p) => p.layer === layer && (!scene || p.scene === scene)) }))
    .filter((t) => t.parts.length)
    .map((t) => ({ kind: 'track', t, group: '' }));
}
// what is picked from the preview (or anywhere) opens its group, so the timeline shows it
scopeEffect(() => {
  const ps = picksOf(selection());
  untracked(() => ps.forEach((k) => k.scene && openGroup(k.scene)));
});
