// Which feedback the panel lists (docs/decisions/feedback.md#feedback-bar): by state (未解决 / 已解决 / 已失效 / 全部),
// by who said it, and "about the pick" (a target in the pick, or a time that meets a picked stretch), in time order.
// Kept free of the UI so the rules are tested alone (test/feedback-filter.test.ts).
import { idOfPath } from '../../core/feedback-targets.ts';
import type { TargetNow } from '../../core/feedback-place.ts';

export type Filter = 'open' | 'resolved' | 'lapsed' | 'all';
export const FILTERS: Filter[] = ['open', 'resolved', 'lapsed', 'all'];

/** What the panel needs of a piece of feedback (said.ts Item). */
export type Listed = { t: number; to?: number; resolved?: boolean; lapsed?: boolean; who?: string; targets?: TargetNow[]; names?: string[] };
/** What is picked: elements by id, keyframes by their key-pick ids, a stretch of the ruler. */
export type Pick = { elements: ReadonlySet<string>; keys: ReadonlySet<string>; stretch?: { t: number; to: number } | null };

/** Open (not lapsed), resolved, lapsed (open, every target gone), or any. */
export function inFilter(it: Listed, f: Filter): boolean {
  if (f === 'open') return !it.resolved && !it.lapsed;
  if (f === 'resolved') return !!it.resolved;
  if (f === 'lapsed') return !it.resolved && !!it.lapsed;
  return true;
}

/** Whether it is about what is picked: one of its targets is a picked element (or keyframes of one), one of its
 * keyframes is picked, or its moment or stretch meets the picked stretch. Nothing picked: every one is. */
export function aboutPick(it: Listed, p: Pick, fps: number): boolean {
  if (!p.elements.size && !p.keys.size && !p.stretch) return true;
  if (p.stretch && it.t <= p.stretch.to + 1e-6 && (it.to ?? it.t) >= p.stretch.t - 1e-6) return true;
  // a picked keyframe's id: element, value and frame (key-pick.ts keyId)
  const picked = [...p.keys].map((id) => id.split('\u0000')).map(([element, name, frame]) => ({ element, name, frame: Number(frame) }));
  for (const x of it.targets ?? []) {
    const g = x.target;
    if ('element' in g && p.elements.has(idOfPath(g.element))) return true;
    if ('node' in g && p.elements.has(idOfPath(g.node))) return true;
    if ('keys' in g) {
      const id = idOfPath(g.keys);
      if (p.elements.has(id)) return true;
      if (picked.some((k) => k.element === id && k.name === g.value && (!g.at || g.at.some((a) => Math.abs(a - k.frame / fps) < 0.5 / fps)))) return true;
    }
  }
  return !it.targets && (it.names ?? []).some((n) => p.elements.has(n));
}

/** The feedback the panel lists, in time order. */
export function listed<T extends Listed>(all: readonly T[], o: { filter: Filter; who?: string | null; pick?: Pick | null; fps: number }): T[] {
  return all
    .filter((it) => inFilter(it, o.filter) && (!o.who || it.who === o.who) && (!o.pick || aboutPick(it, o.pick, o.fps)))
    .sort((a, b) => a.t - b.t || (a.to ?? a.t) - (b.to ?? b.t));
}
