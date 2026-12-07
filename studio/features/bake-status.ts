// What the preview knows of its baked seconds (studio/features/bake-preview.ts), per window: which seconds of the
// composition shown are baked as it is now, which one is baking, which this computer could not paint at the film's rate
// when they last played (baked sooner), and what bake, then play waits for (bake-buffer.ts). The play bar draws the
// baked seconds on its track ahead of the playhead, as a video player draws what it has buffered (preview-time.tsx).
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

/** Bake, then play: where it plays from, and the seconds that must be baked before it does. */
export type BakeFirst = { composition: string; at: number; seconds: number[] };
export const bakeFirst = scoped<BakeFirst | null>(null);

/** The baked stretches of a composition (seconds, joined where they meet), for the play bar. */
export function bakedRanges(v: BakeView, name: string): { from: number; to: number }[] {
  if (!name || !v.key.startsWith(`${name}|`)) return [];
  const out: { from: number; to: number }[] = [];
  for (const s of [...v.baked].sort((a, b) => a - b)) {
    const prev = out[out.length - 1];
    if (prev && prev.to === s) prev.to = s + 1;
    else out.push({ from: s, to: s + 1 });
  }
  return out;
}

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
