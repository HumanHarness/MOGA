// A clip on a track is named by its track (`v1/card`, then `v2/card`), while its id is unique in the composition
// (docs/decisions/timeline.md, TSX track compositions). When new rows have a clip on another track than the rows before
// them, however it got there (a drag, an undo, an agent, another device), the pick names it on its new track and that
// track opens its keyframe rows as the old one had them, in the same batch as the rows (#2460).
import { untracked } from 'nsh';
import type { TimelineRows } from '../../core/timeline-edit-rpc.ts';
import { selection } from '../store';
import { loadPicked, onRows, opened } from './timeline-rows';

/** Each clip's track, by the clip's id, on the rows of a track composition. */
function tracksOf(all: TimelineRows): Map<string, string> {
  const on = new Map<string, string>();
  for (const r of all.rows) if (!r.layer) for (const c of r.clips) if (c.element.startsWith(`${r.id}/`)) on.set(c.element.slice(r.id.length + 1), r.id);
  return on;
}

onRows((before, after) => {
  if (!before || !after || before.layout !== 'tracks' || after.layout !== 'tracks') return;
  const was = tracksOf(before);
  const now = tracksOf(after);
  const moved = new Map<string, string>();
  for (const [id, track] of now) {
    const from = was.get(id);
    if (from && from !== track) moved.set(`${from}/${id}`, `${track}/${id}`);
  }
  if (!moved.size) return;
  const s = untracked(selection);
  const to = (id: string) => moved.get(id) ?? id;
  const picked = [s?.layer, ...(s?.layers ?? []), ...(s?.codeLayers ?? []), ...(s?.picks ?? []).map((p) => p.layer)].filter(
    (id): id is string => !!id && moved.has(id),
  );
  if (!s || !picked.length) return;
  const next = {
    ...s,
    ...(s.layer ? { layer: to(s.layer) } : {}),
    ...(s.layers ? { layers: s.layers.map(to) } : {}),
    ...(s.codeLayers ? { codeLayers: s.codeLayers.map(to) } : {}),
    ...(s.pageParts
      ? { pageParts: { ...s.pageParts, in: s.pageParts.in.map((p) => ({ ...p, inPage: { ...p.inPage, element: to(p.inPage.element) } })) } }
      : {}),
    ...(s.byHand ? { byHand: Object.fromEntries(Object.entries(s.byHand).map(([l, on]) => [to(l), on])) } : {}),
    ...(s.picks ? { picks: s.picks.map((p) => ({ ...p, layer: to(p.layer) })) } : {}),
  };
  selection.set(next);
  const open = { ...untracked(opened) };
  for (const id of picked) {
    const how = open[id.slice(0, id.indexOf('/'))];
    if (how) open[to(id).slice(0, to(id).indexOf('/'))] = how;
  }
  opened.set(open);
  loadPicked(next);
});
