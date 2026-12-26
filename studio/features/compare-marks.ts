// What a change did to each layer or clip of a composition, laid out along time (docs/decisions/timeline.md#compare):
// the rows of the version after the change, with what it removed at its old place, and for each layer or clip where it
// was, what happened to it and which of its values changed. Pure: the rows come from timeline_rows at both versions, the
// units and the time put in or cut out from `changes`. compare-timeline.ts holds it, timeline-compare.tsx draws it.
import type { Unit } from '../../core/change-review.ts';
import { shiftedTo, type Shift } from '../../core/time-shift.ts';
import type { RowClip, TimelineRow, TimelineRows } from '../../core/timeline-edit-rpc.ts';
import { treeRows } from './timeline-tree.ts';

/** follows: it only moved along because time was put in or cut out before it (顺延). */
export const MARK_KINDS = ['changed', 'added', 'removed', 'follows'] as const;
export type MarkKind = (typeof MARK_KINDS)[number];
export type Span = { start: number; end: number };
/** A value that changed: on the element itself, or on a node inside a track's clip (`node`, its path in the clip). */
export type MarkField = { attr: string; tag: string; node?: string; before?: string; after?: string };
export type Mark = {
  /** The element's path, as the version after has it (before, for one removed). */
  id: string;
  /** Undefined when the change did nothing to it. */
  kind?: MarkKind;
  after?: { row: string; clip: RowClip };
  before?: { row: string; clip: RowClip };
  /** The parts of the change that are its own: what taking it back takes back. */
  units: Unit[];
  /** How far its start and end moved beyond what followed from time put in or cut out (seconds); none when neither did. */
  moved?: { start: number; end: number };
  /** How far it followed (seconds). */
  followed?: number;
  /** The track it was on, when it is on another now. */
  from?: string;
  fields: MarkField[];
  /** How many elements changed inside it: a group's or a layer's own, or the composition it places. */
  inside: number;
  /** The composition it places, when that changed inside: its own tab compares it under the same comparison. */
  nested?: string;
};
/** A row as compare mode draws it: a layer with its own mark, or a track with a mark for each clip on it on either side. */
export type MarkRow = { row: TimelineRow; depth: number; marks: Mark[] };

const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
const TIMES = new Set(['start', 'duration']);
const ATTR = /\/attrs\/([^/]+)$/;
type Written = { tag?: string; attrs?: Record<string, string> };

/** The values of a unit that changed, besides when it plays. */
function fieldsOf(u: Unit, tag: string, node?: string): MarkField[] {
  return u.fields.flatMap((f) => {
    const attr = ATTR.exec(f.path)?.[1];
    if (!attr || TIMES.has(attr)) return [];
    return [{ attr, tag, ...(node ? { node } : {}), ...value('before', f.before), ...value('after', f.after) }];
  });
}
const value = (side: 'before' | 'after', v: unknown) => (typeof v === 'string' ? { [side]: v } : {});
/** The values that differ between an element as it was and as it is on another track. */
function fieldsBetween(gone: Unit, came: Unit): MarkField[] {
  const a = gone.fields.find((f) => f.after === undefined)?.before as Written | undefined;
  const b = came.fields.find((f) => f.before === undefined)?.after as Written | undefined;
  const [x, y] = [a?.attrs ?? {}, b?.attrs ?? {}];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])]
    .filter((k) => !TIMES.has(k) && x[k] !== y[k])
    .map((attr) => ({ attr, tag: b?.tag ?? '', ...value('before', x[attr]), ...value('after', y[attr]) }));
}

/** Compare mode's rows of a composition, top first. `all`: every unit of the change, for what changed in the compositions
 * it places. */
export function markRows(before: TimelineRows, after: TimelineRows, units: readonly Unit[], all: readonly Unit[], shifts: readonly Shift[]): MarkRow[] {
  const layers = units.filter((u) => u.kind === 'layer' && u.layer);
  const byLayer = new Map(layers.map((u) => [u.layer!, u]));
  const under = (id: string) => layers.filter((u) => u.layer!.startsWith(`${id}/`) && !u.follows);
  const placed = (c?: RowClip) => (c?.composition ? all.filter((u) => u.kind === 'layer' && u.composition === c.composition && !u.follows).length : 0);

  const opens = (c?: RowClip) => (placed(c) ? { nested: c!.composition! } : {});
  const mark = (id: string, was: Mark['before'], is: Mark['after'], more: { units: Unit[]; fields: MarkField[]; inside: number; from?: string }): Mark => {
    const own = more.units.find((u) => u.layer === id);
    const base = { id, ...(is ? { after: is } : {}), ...(was ? { before: was } : {}), units: more.units, fields: more.fields, inside: more.inside };
    if (!was || !is) return { ...base, ...(more.units.length ? { kind: is ? ('added' as const) : ('removed' as const) } : {}) };
    const [a, b] = [was.clip, is.clip];
    // told apart from what it followed, a clip trimmed after time was put in before it is trimmed by its own amount
    const followed = shiftedTo(shifts, a.start) - a.start;
    const start = b.start - a.start - followed;
    const end = b.end - a.end - followed;
    const timed = more.from !== undefined || !!own?.fields.some((f) => TIMES.has(ATTR.exec(f.path)?.[1] ?? ''));
    const moved = timed && !own?.follows && !(near(start, 0) && near(end, 0)) ? { start, end } : undefined;
    const changed = !!moved || more.from !== undefined || more.fields.length > 0 || more.inside > 0 || !!(own && !own.follows);
    const by = near(b.start, a.start) ? b.end - a.end : b.start - a.start;
    return {
      ...base,
      ...(more.from !== undefined ? { from: more.from } : {}),
      ...opens(b),
      ...(changed ? { kind: 'changed' as const, ...(moved ? { moved } : {}) } : own?.follows ? { kind: 'follows' as const, followed: by } : {}),
    };
  };

  if (after.layout === 'tracks') {
    const clips = (r: TimelineRows) => new Map(r.rows.flatMap((row) => row.clips.map((clip) => [clip.element, { row: row.id, clip }] as const)));
    const [was, is] = [clips(before), clips(after)];
    // a clip put on another track is written there and taken out here, under the same id of its own
    const own = (id: string) => id.slice(id.indexOf('/') + 1);
    const gone = new Map([...was].filter(([id]) => !is.has(id)).map(([id, x]) => [own(id), x]));
    const of = (id: string) => (byLayer.has(id) ? [byLayer.get(id)!] : []);
    const inner = (id: string, c: RowClip) =>
      under(id).flatMap((u) => fieldsOf(u, c.nodes?.find((n) => n.id === u.layer)?.tag ?? '', u.layer!.slice(id.length + 1)));
    const marks = [...is].map(([id, now]) => {
      const then = was.get(id);
      const from = then ? undefined : gone.get(own(id));
      const tag = now.clip.tsx?.tag ?? now.clip.type;
      if (from) {
        gone.delete(own(id));
        const us = [...of(id), ...of(from.clip.element)];
        const fields = us.length === 2 ? fieldsBetween(us[1]!, us[0]!) : [];
        return mark(id, from, now, { units: us, fields, inside: placed(now.clip), from: from.row });
      }
      const us = then ? [...of(id), ...under(id)] : of(id);
      const fields = then ? [...of(id).flatMap((u) => fieldsOf(u, tag)), ...inner(id, now.clip)] : [];
      return mark(id, then, now, { units: us, fields, inside: then ? under(id).length + placed(now.clip) : 0 });
    });
    for (const x of gone.values()) marks.push(mark(x.clip.element, x, undefined, { units: of(x.clip.element), fields: [], inside: 0 }));
    const rows = withGone(after.rows, before.rows);
    return rows.map((row) => ({
      row,
      depth: 0,
      marks: marks.filter((m) => m.after?.row === row.id || m.before?.row === row.id).sort((x, y) => startOf(x) - startOf(y)),
    }));
  }

  const [was, is] = [new Map(before.rows.map((r) => [r.id, r])), new Map(after.rows.map((r) => [r.id, r]))];
  return treeRows(withGone(after.rows, before.rows), () => true).map(({ depth, ...row }) => {
    const [a, b] = [was.get(row.id), is.get(row.id)];
    const u = byLayer.get(row.id);
    const side = (r?: TimelineRow) => (r?.clips[0] ? { row: r.id, clip: r.clips[0] } : undefined);
    const fields = a && b && u ? fieldsOf(u, row.tsx?.tag ?? '') : [];
    const nested = a && b ? placed(b.clips[0]) : 0;
    const m = mark(row.id, side(a), side(b), { units: u ? [u] : [], fields, inside: nested });
    // what changed inside a group or a layer is on rows of its own: this one only says how many
    return { row, depth, marks: [{ ...m, inside: nested + (a && b ? under(row.id).length : 0) }] };
  });
}

const startOf = (m: Mark) => (m.after ?? m.before)!.clip.start;

/** The rows after, with those only the version before has, each under the row it was under there. */
function withGone(after: readonly TimelineRow[], before: readonly TimelineRow[]): TimelineRow[] {
  const out = [...after];
  const has = new Set(after.map((r) => r.id));
  const group = (r: TimelineRow) => r.layer?.group;
  for (const [k, r] of before.entries()) {
    if (has.has(r.id)) continue;
    const beside = before.slice(0, k).findLast((x) => group(x) === group(r) && has.has(x.id));
    const inside = (id: string) => out.findLastIndex((x) => x.id === id || x.id.startsWith(`${id}/`)) + 1;
    out.splice(beside ? inside(beside.id) : out.findIndex((x) => x.id === group(r)) + 1, 0, r);
    has.add(r.id);
  }
  return out;
}

/** Where a mark was: on the clock before, or where that is now with the two versions lined up by content. */
export function oldSpan(m: Mark, shifts: readonly Shift[]): Span | null {
  const c = m.before?.clip;
  return c ? { start: shiftedTo(shifts, c.start), end: shiftedTo(shifts, c.end, true) } : null;
}
/** The stretch a change is seen in: where it is, and where it was if it moved or is gone. */
export function markSpan(m: Mark, shifts: readonly Shift[]): Span {
  const was = oldSpan(m, shifts);
  const is = m.after?.clip;
  if (!is) return was ?? { start: 0, end: 0 };
  if (!was || !m.moved) return { start: is.start, end: is.end };
  return { start: Math.min(was.start, is.start), end: Math.max(was.end, is.end) };
}
/** A moment that tells the two sides apart: between the two starts of what starts elsewhere, past the earlier end of what
 * ends elsewhere, else once it has come in. */
export function markMoment(m: Mark, shifts: readonly Shift[]): number {
  const s = markSpan(m, shifts);
  const [was, is] = [m.moved ? oldSpan(m, shifts) : null, m.after?.clip];
  if (was && is && !near(was.start, is.start)) return Math.min(was.start, is.start) + Math.abs(was.start - is.start) * 0.7;
  if (was && is && !near(was.end, is.end)) return (was.end + is.end) / 2;
  return Math.max(s.start, Math.min(s.end - 0.05, s.start + Math.min(1.3, (s.end - s.start) / 2)));
}

/** Every mark once, in time order: what ‹ and › go through, without those `hidden` and what only follows. */
export function changesInOrder(rows: readonly MarkRow[], shifts: readonly Shift[], hidden: ReadonlySet<MarkKind>): Mark[] {
  const seen = new Map(rows.flatMap((r) => r.marks).map((m) => [m.id, m]));
  return [...seen.values()]
    .filter((m) => m.kind && m.kind !== 'follows' && !hidden.has(m.kind))
    .sort((x, y) => markSpan(x, shifts).start - markSpan(y, shifts).start);
}

/** How many of each kind there are. */
export function countKinds(rows: readonly MarkRow[]): Record<MarkKind, number> {
  const out = { changed: 0, added: 0, removed: 0, follows: 0 };
  for (const m of new Map(rows.flatMap((r) => r.marks).map((x) => [x.id, x])).values()) if (m.kind) out[m.kind]++;
  return out;
}

/**
 * The rows shown. A track stays whatever is on it. A layer row shows
 * - with `only`, when its kind is not hidden, or it holds a row that shows, or it is the one looked at;
 * - without, at the top always, and inside another when that one is open or it changed itself.
 * `left`: how many top layers are left out.
 */
export function shownRows(
  rows: readonly MarkRow[],
  o: { layout: TimelineRows['layout']; only: boolean; hidden: ReadonlySet<MarkKind>; looked: string | null; open: ReadonlySet<string> },
): { rows: MarkRow[]; left: number } {
  if (o.layout === 'tracks') return { rows: [...rows], left: 0 };
  const parent = (id: string) => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : null);
  const marked = (r: MarkRow) => {
    const k = r.marks[0]?.kind;
    return (!!k && !o.hidden.has(k)) || r.row.id === o.looked;
  };
  const show = new Set<string>();
  for (const r of rows) if (marked(r)) for (let id: string | null = r.row.id; id; id = parent(id)) show.add(id);
  if (!o.only)
    for (const r of rows) {
      const k = r.marks[0]?.kind;
      const up = parent(r.row.id);
      if (up === null ? !k || k === 'follows' || !o.hidden.has(k) : show.has(up) && o.open.has(up)) show.add(r.row.id);
    }
  return { rows: rows.filter((r) => show.has(r.row.id)), left: rows.filter((r) => r.depth === 0 && !show.has(r.row.id)).length };
}
