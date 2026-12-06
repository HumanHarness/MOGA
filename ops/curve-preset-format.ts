// What a person's own curve preset is (ops/curve-presets.ts keeps them on this computer, hub/curve-presets.ts with the
// account): its ease checked the same way on both sides, and the rule two copies of the list are merged by. No Node
// here: the Hub's Worker reads it too.
import { namedEase } from '../core/eases.ts';

export type CurvePresetEase = [number, number, number, number] | 'linear' | string | { bounce: number; dur: number } | { stiffness: number; damping: number };
export type MyCurvePreset = {
  id: string;
  name: string;
  ease: CurvePresetEase;
  /** When it last changed (ms since 1970): of two copies, the later wins. */
  updated: number;
  deleted?: true;
  /** The account it went to (a Hub user id); none while it was only made here. */
  account?: string;
};
/** At most this many presets per person, and this long a name. */
export const MAX_PRESETS = 200;
export const MAX_NAME = 60;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
/** The ease as a preset keeps it, or an error saying what one is. */
export function checkPresetEase(e: unknown): CurvePresetEase {
  if (Array.isArray(e) && e.length === 4 && e.every(finite)) return e as [number, number, number, number];
  if (e === 'linear') return e;
  if (typeof e === 'string' && !e.startsWith('{') && namedEase(e)) return e;
  if (e && typeof e === 'object') {
    const o = e as Record<string, unknown>;
    if (finite(o.bounce) && finite(o.dur) && o.bounce > -1 && o.bounce < 1 && o.dur > 0) return { bounce: o.bounce, dur: o.dur };
    if (finite(o.stiffness) && finite(o.damping) && o.stiffness > 0 && o.damping > 0) return { stiffness: o.stiffness, damping: o.damping };
  }
  throw new Error(
    'a curve preset is a speed curve [x1, y1, x2, y2], "linear", a spring { bounce, dur } or { stiffness, damping }, or a named curve such as "outBack(1.7)" (not a token: it belongs to its project)',
  );
}
export function checkName(name: unknown): string {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n || n.length > MAX_NAME) throw new Error(`a curve preset's name is 1 to ${MAX_NAME} characters`);
  return n;
}

/** Of two lists of the same person's presets, each id's later copy (a deletion too), newest first. */
export function merge(a: readonly MyCurvePreset[], b: readonly MyCurvePreset[]): MyCurvePreset[] {
  const by = new Map<string, MyCurvePreset>();
  for (const p of [...a, ...b]) {
    const was = by.get(p.id);
    if (!was || p.updated > was.updated) by.set(p.id, p);
  }
  return [...by.values()].sort((x, y) => y.updated - x.updated);
}
