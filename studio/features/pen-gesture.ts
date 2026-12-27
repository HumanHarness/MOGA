import { apply, type Pt } from '../../core/preview-boxes.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { distance, lifted, movePart, onCurve, splitAt, toggleAnchor, transform, writeOutline, type Outline, type Part } from '../../core/pen-edit.ts';
import { here, scoped, scopedComputed } from '../scope';
import { playhead, selection } from '../store';
import type { Point } from '../ui/spot';
import { tokenList } from './choices';
import { tokenMap } from './curve-maths';
import { DRAG_SLOP } from './double-press';
import { held } from './held-stage';
import { tsxHeld } from './held-tsx';
import { penTarget, type PenTarget, type WrittenPath } from './pen-target';
import { followed } from './stage-follow';
import { tsxOpen } from './tsx-open';
import { tsxPick } from './tsx-picked';
import { sameValue } from './value-tune';

const selected = scoped<{ key: string; ids: number[] } | null>(null);
export const pathPick = scopedComputed(() => {
  const open = tsxOpen(),
    s = selection(),
    pick = tsxPick();
  if (!open) return null;
  return pick.kind === 'node' || pick.kind === 'layer' ? pick : s?.scope === 'layer' ? { kind: 'layer' as const, layer: s.layer } : null;
});
/** The outline let go and on its way to the file: the stage draws it already, the tree has it once the write is back. */
const written = scoped<(WrittenPath & { path: string }) | null>(null);
const target = scopedComputed(() => {
  const p = pathPick(),
    open = tsxOpen();
  if (!p || !open) return null;
  const box = followed()?.boxes.find((b) => b.layer === p.layer)?.frame;
  const own = written();
  return penTarget(open.tree, p, playhead(), box, () => tokenMap(tokenList(open.path)), own?.path === open.path ? own : null);
});
const key = (t: PenTarget) => JSON.stringify([tsxOpen()?.path, t.layer, t.node, t.at]);
const picked = (t: PenTarget) => (selected()?.key === key(t) ? selected()!.ids.filter((i) => i < t.contour.points.length) : []);
const select = (t: PenTarget, ids: number[]) => selected.set({ key: key(t), ids });
const controls = (t: PenTarget, o = t.contour) => o.points.map((a) => transform(a, t.matrix));
type Drag = { target: PenTarget; key: string; from: Pt; index: number; part: Part; ids: number[]; alt: boolean; next?: Outline; box?: Pt };
const drag = scoped<Drag | null>(null);

function adapter(t: PenTarget, source = t.source) {
  return tsxHeld({ layer: t.layer, node: t.node, attr: 'd', read: () => writeOutline(t.contour), source });
}
function commit(t: PenTarget, src: string, key: string) {
  const w = here();
  const mine = { path: tsxOpen()?.path ?? '', layer: t.layer, node: t.node, src };
  written.set(mine);
  void held()
    .commit(key)
    .then(() => w.run(() => written() === mine && written.set(null)));
}
function save(t: PenTarget, d: string, source = t.source) {
  const a = adapter(t, source);
  held().hold(a, d);
  commit(t, source(d), a.key);
}
export function cancelEdit() {
  const d = drag();
  if (d?.next) held().cancel(adapter(d.target).key);
  drag.set(null);
  selected.set(null);
  return !!d;
}
export function editView() {
  const d = drag(),
    t = d?.target ?? target();
  if (!t) return null;
  const o = d?.next ?? t.contour;
  return { points: controls(t, o), closed: o.closed, ids: picked(t), box: d?.box ? ([d.from, d.box] as const) : null };
}

export function editPress(e: Point, k: number) {
  const t = target();
  if (!t) return false;
  const from: Pt = [e.locationX / k, e.locationY / k],
    points = controls(t),
    ids = picked(t);
  let hit: { index: number; part: Part } | undefined;
  let best = 8 / k;
  for (const part of ['point', 'incoming', 'outgoing'] as const) {
    for (const [index, a] of points.entries()) {
      if (part !== 'point' && distance(a[part], a.point) * k < 2) continue;
      const dist = distance(from, a[part]);
      if (dist < best) {
        best = dist;
        hit = { part, index };
      }
    }
  }
  const begin = (index: number, part: Part, ids: number[], box?: Pt) => {
    select(t, ids);
    drag.set({ target: t, key: key(t), index, part, from, ids, alt: !!e.modifiers?.alt, box });
    return true;
  };
  if (hit) {
    const { index, part } = hit;
    const group = part === 'point' && (ids.includes(index) || e.modifiers?.shift) ? [...new Set([...ids, index])] : [index];
    return begin(index, part, group);
  }
  if (e.modifiers?.shift) return begin(-1, 'point', [], from);
  const segment = onCurve(
    lifted(t.contour, true).map((p) => transform(p, t.matrix)),
    t.contour.closed,
    from,
    6 / k,
  );
  if (segment) {
    const edit = t.reshape((o) => splitAt(o, segment.index, segment.t));
    if (edit) {
      save(t, edit.d, () => edit.src);
      select(t, [segment.index + 1]);
    }
    return true;
  }
  selected.set(null);
  return false;
}

export function editMove(e: Point, k: number) {
  const d = drag();
  if (!d) return;
  const t = d.target,
    to: Pt = [e.locationX / k, e.locationY / k];
  if (d.box) {
    const inside = (x: number, i: 0 | 1) => (x - d.from[i]) * (x - to[i]) <= 0;
    select(
      t,
      controls(t).flatMap(({ point: [x, y] }, i) => (inside(x, 0) && inside(y, 1) ? [i] : [])),
    );
    drag.set({ ...d, box: to });
    return;
  }
  if (!d.next && distance(d.from, to) * k < DRAG_SLOP) return;
  const a = apply(t.inverse, d.from),
    b = apply(t.inverse, to);
  const next = movePart(t.contour, d.ids, d.index, d.part, [b[0] - a[0], b[1] - a[1]], !!e.modifiers?.alt, !!e.modifiers?.shift);
  drag.set({ ...d, next });
  held().hold(adapter(t), writeOutline(next));
}

export function editRelease(cancel: boolean) {
  const d = drag();
  if (!d) return;
  const t = target();
  // the file may write the same outline its own way
  if (cancel || !t || key(t) !== d.key || !sameValue(valueOf(t.src, t.fps), valueOf(d.target.src, d.target.fps))) {
    cancelEdit();
    return;
  }
  drag.set(null);
  if (d.next) commit(d.target, d.target.source(writeOutline(d.next)), adapter(d.target).key);
  else if (d.alt && d.part === 'point' && !d.box) {
    const next = toggleAnchor(t.contour, d.index);
    save(t, writeOutline(next));
  }
}

export function deleteAnchors() {
  const t = target();
  if (!t) return false;
  const ids = picked(t);
  if (!ids.length) return true;
  if (drag()) return cancelEdit();
  const edit = t.reshape((o) => ({ ...o, points: o.points.filter((_, i) => !ids.includes(i)) }));
  if (edit) {
    selected.set(null);
    save(t, edit.d, () => edit.src);
  }
  return true;
}
