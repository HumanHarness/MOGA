// What the preview knows of its baked seconds (studio/features/bake-preview.ts), per window: which seconds of the
// composition shown are baked as it is now, which one is baking, and what bake, then play waits for (bake-buffer.ts). The play bar draws the
// baked seconds on its track ahead of the playhead, as a video player draws what it has buffered (preview-time.tsx).
import { untracked } from 'nsh';
import { perScope, scoped } from '../scope';

export type BakeView = {
  /** The composition, theme and look the seconds are for, and the edit they are for (a new one starts empty). */
  key: string;
  /** While checking disk, remembered seconds can be drawn. Playback waits for their confirmation. */
  checking: boolean;
  /** Seconds baked as the film is now. */
  baked: ReadonlySet<number>;
  /** Seconds unavailable to this bake (unsupported or evicted), which play live. */
  live: ReadonlySet<number>;
  /** The second baking now, if any. */
  baking: number | null;
  request: string | null;
};
export const bakeView = scoped<BakeView>({ key: '', checking: true, baked: new Set(), live: new Set(), baking: null, request: null });
const remembered = perScope(() => ({ document: '', settings: '', seconds: new Map<string, ReadonlySet<number>>() }));

/** Bake, then play: where it plays from, and the seconds that must be baked before it does. */
export type BakeFirst = { composition: string; at: number; seconds: number[] };
export const bakeFirst = scoped<BakeFirst | null>(null);
/** Playing what bake, then play baked (bake-buffer.ts playingBaked). */
export const bakePlayed = scoped(false);

/** How far the second baking now is, as the bake op tells it frame by frame (the project's events, live.ts). */
export type BakeProgress = { composition: string; second: number; share: number; request?: string };
export const bakeProgress = scoped<BakeProgress | null>(null);
export function heardBake(e: BakeProgress) {
  const v = bakeView();
  if (e.request && e.request === v.request && e.second === v.baking) bakeProgress.set(e);
}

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
export function startView(key: string, document: string, settings: string, fresh: boolean) {
  const wait = untracked(bakeFirst);
  if (wait && !key.startsWith(`${wait.composition}|`)) bakeFirst.set(null);
  const memory = remembered();
  if (memory.document !== document || fresh) memory.seconds.clear();
  else if (memory.settings) memory.seconds.set(memory.settings, untracked(bakeView).baked);
  memory.document = document;
  memory.settings = settings;
  bakeProgress.set(null);
  bakeView.set({ key, checking: true, baked: memory.seconds.get(settings) ?? new Set(), live: new Set(), baking: null, request: null });
}
/** The completed files that still belong to this view. An older request may finish after a switch back to the same settings. */
export function checked(key: string, seconds: number[], pruned = false) {
  const v = bakeView();
  if (v.key !== key) return;
  const baked = new Set(seconds);
  // A wait longer than the disk budget can hold must still be able to play: the evicted seconds play live.
  const live = pruned ? new Set([...v.live, ...v.baked].filter((s) => !baked.has(s))) : v.live;
  if (pruned) remembered().seconds.clear();
  bakeView.set({ ...v, checking: false, baked, live });
}
export function baking(key: string, s: number | null, request: string | null = null) {
  const v = bakeView();
  if (v.key === key && v.request !== request) {
    bakeProgress.set(null);
    bakeView.set({ ...v, baking: s, request });
  }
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
