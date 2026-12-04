// What a change did to an element, in a line, and the clock its times are shown on.
import type { Unit } from '../api';
import { t as tr } from 'nsh/i18n';
import { leaf, unitName, unitWhat } from './review';

/** A change that moved in time, with both sides to line up. */
export const moved = (u: Unit | null) => !!u && (u.change === 'retimed' || u.change === 'both') && !!u.before && !!u.after;
/** A time as 0:01.2. */
export const clock = (t: number) => {
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`;
};
/** A value in a few characters: motion by its presets' names (pop, press), never raw JSON for a list of steps. */
const short = (v: unknown): string => {
  if (v === undefined) return tr('compare.none');
  const named = (x: unknown) => (x && typeof x === 'object' && 'use' in x ? String((x as { use: unknown }).use) : null);
  if (Array.isArray(v) && v.length && v.every(named)) return v.map(named).join(tr('common.list_sep'));
  if (named(v)) return named(v)!;
  if (v && typeof v === 'object') return Array.isArray(v) ? tr('compare.items', { n: v.length }) : '…';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 14 ? s.slice(0, 13) + '…' : s;
};
/** The words on an element's chip: its name and, for one field, the value before and after. */
/** What a change did to an element, in a line: logo · fontSize 160 → 200, sub · 入场 0:00.6 → 0:01.2. */
export function chipText(u: Unit) {
  if (u.change === 'added') return `${unitName(u)} · ${tr('review.added')}`;
  if (u.change === 'removed') return `${unitName(u)} · ${tr('review.removed')}`;
  if (u.was) return `${unitName(u)} · ${u.was.scene} → ${u.scene}`;
  if (moved(u) && Math.abs(u.before!.enter - u.after!.enter) > 0.001)
    return `${unitName(u)} · ${tr('compare.enter')} ${clock(u.before!.enter)} → ${clock(u.after!.enter)}`;
  const f = u.fields.length === 1 && u.status === 'changed' ? u.fields[0]! : null;
  // a list of steps whose names did not change (a preset's timing or strength): say what kind, not the same names twice
  return f && short(f.before) !== short(f.after)
    ? `${unitName(u)} · ${leaf(f.path).replace(/^props\./, '')} ${short(f.before)} → ${short(f.after)}`
    : `${unitName(u)} · ${u.change === 'restyled' ? tr('compare.restyled') : u.change === 'both' ? tr('compare.restyled_retimed') : unitWhat(u)}`;
}
