// A composition in TSX on the timeline panel (docs/decisions/nodes.md TB9): its rows nest as its tree does, each
// element's children under it, shown while it is open (its chevron, `opened` in timeline-rows.ts, the same press that
// shows its values). A layer's nodes come in the order they are written, as its nodes run down to its Output; any other
// element's children come top first, as they are drawn. Pure: timeline-group.tsx arrange() lays the panel out with it.
import { isPicture } from '../../core/tsx-tree.ts';
import { textSource } from '../../core/tsx-values.ts';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';

/** How far a row of a composition in TSX, and its value rows, step in for each element it is in. */
export const TREE_STEP = 16;

/** A row of a composition in TSX as the panel lays it out: how deep it is in the tree (0 under the composition). */
export type TreeRow = TimelineRow & { depth: number };

/** The rows of a composition in TSX, top first, each open element's children right under it, deeper by one. */
export function treeRows(rows: readonly TimelineRow[], open: (id: string) => boolean): TreeRow[] {
  const under = new Map<string, TimelineRow[]>();
  const top: TimelineRow[] = [];
  const ids = new Set(rows.map((r) => r.id));
  for (const r of rows) {
    const g = r.layer?.group;
    if (g !== undefined && ids.has(g)) under.set(g, [...(under.get(g) ?? []), r]);
    else top.push(r);
  }
  const out: TreeRow[] = [];
  const put = (r: TimelineRow, depth: number) => {
    out.push({ ...r, depth });
    if (!open(r.id)) return;
    for (const c of childrenOf(r, under.get(r.id) ?? [])) put(c, depth + 1);
  };
  for (const r of top) put(r, 0);
  return out;
}

/** A row's children as the panel shows them: a layer's, a video's or an image's in the order written (its `tsx.children`), others as given. */
function childrenOf(r: TimelineRow, kids: TimelineRow[]): TimelineRow[] {
  if (!r.tsx || (r.tsx.tag !== 'Layer' && !isPicture(r.tsx))) return kids;
  // a child row's id is its parent's and its own id
  const at = (c: TimelineRow) => {
    const own = c.id.slice(r.id.length + 1).split('/')[0]!;
    const i = r.tsx!.children.indexOf(own);
    return i < 0 ? r.tsx!.children.length : i;
  };
  return [...kids].sort((a, b) => at(a) - at(b));
}

/** What a value's diamond writes on an element of a composition in TSX, at moment `t` from the element's start: the
 * keyframe there taken away (set_param remove), or, when it is the last, the attribute written at rest (set_tsx_attr:
 * set_param keeps a TSX value's last keyframe); with none there, a keyframe of the value it has then (`now`: set_param
 * has no split for TSX). */
export function tsxKeyToggle(
  stops: readonly { t: number; v: unknown }[],
  here: { t: number; v: unknown } | undefined,
  t: number,
  now: unknown,
): { op: 'set_param'; input: { t: number; value?: unknown; remove?: true } } | { op: 'set_tsx_attr'; value: string } {
  if (!here) return { op: 'set_param', input: { t, value: now } };
  if (stops.length > 1) return { op: 'set_param', input: { t: here.t, remove: true } };
  return { op: 'set_tsx_attr', value: typeof here.v === 'string' ? textSource(here.v) : `{${here.v}}` };
}
