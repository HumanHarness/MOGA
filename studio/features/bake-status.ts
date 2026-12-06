// What the preview knows of its baked seconds (studio/features/bake-preview.ts), per window: which seconds of the
// composition shown are baked as it is now, which one is baking, which this computer could not paint at the film's rate
// when they last played, and whether playing is waiting for seconds to bake (the 等烘焙 choice, preview-quality.ts).
// The play bar draws it under the track (bake-bar.tsx), as an editor's render bar does.
import { untracked } from 'nsh';
import { scoped } from '../scope';

export type BakeView = {
  /** The composition, theme and look the seconds are for, and the edit they are for (a new one starts empty). */
  key: string;
  /** Seconds baked as the film is now. */
  baked: ReadonlySet<number>;
  /** Seconds that cannot be baked here (a look only the Mac's WebKit capture bakes), which play live. */
  live: ReadonlySet<number>;
  /** The second baking now, if any. */
  baking: number | null;
};
export const bakeView = scoped<BakeView>({ key: '', baked: new Set(), live: new Set(), baking: null });

/** Seconds of each composition this computer painted too slowly when they last played. */
export const slowSeconds = scoped<ReadonlyMap<string, ReadonlySet<number>>>(new Map());

/** Playing waits here: from the second it stopped before, the seconds that must be baked before it plays on. */
export type Buffering = { composition: string; at: number; seconds: number[] };
export const buffering = scoped<Buffering | null>(null);

/** A new film, look or edit (bake-preview.ts's effect, which must not come to depend on what it sets). */
export function startView(key: string) {
  if (untracked(bakeView).key !== key) bakeView.set({ key, baked: new Set(), live: new Set(), baking: null });
}
export function baking(key: string, s: number | null) {
  const v = bakeView();
  if (v.key === key && v.baking !== s) bakeView.set({ ...v, baking: s });
}
/** Second s is done: baked, or (`live`) it cannot be baked here. */
export function baked(key: string, s: number, live = false) {
  const v = bakeView();
  if (v.key !== key) return;
  const next = new Set(live ? v.live : v.baked);
  next.add(s);
  bakeView.set({ ...v, [live ? 'live' : 'baked']: next, baking: v.baking === s ? null : v.baking });
}
/** Whether second s needs nothing more before it plays: baked, or it cannot be. */
export const ready = (v: BakeView, s: number) => v.baked.has(s) || v.live.has(s);
export function markSlow(name: string, seconds: number[]) {
  const all = slowSeconds();
  const had = all.get(name);
  if (had && seconds.every((s) => had.has(s))) return;
  const next = new Map(all);
  next.set(name, new Set([...(had ?? []), ...seconds]));
  slowSeconds.set(next);
}
