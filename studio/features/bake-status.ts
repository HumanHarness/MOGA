// What the preview knows of its baked seconds (studio/features/bake-preview.ts), per window: which seconds of the
// composition shown are baked as it is now, which one is baking, and what bake, then play waits for (bake-buffer.ts). The play bar draws the
// baked seconds on its track ahead of the playhead, as a video player draws what it has buffered (preview-time.tsx).
import { untracked } from 'nsh';
import { perScope, scoped } from '../scope';

export type BakeView = {
  /** The composition, theme and look the seconds are for, and the edit they are for (a new one starts empty). */
  key: string;
  /** The range, count and playback wait for the disk check to confirm this variant. */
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
// Decoder feedback names the file it read. A late report about a different variant cannot change this view.
const files = perScope(() => ({ document: '', keys: {} as Record<number, string>, unreadable: new Set<string>() }));

/** Bake, then play: where it plays from, and the seconds that must be baked before it does. */
export type BakeFirst = { composition: string; at: number; to: number; seconds: number[] };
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
  if (v.checking || !name || !v.key.startsWith(`${name}|`)) return [];
  const out: { from: number; to: number }[] = [];
  for (const s of [...v.baked].sort((a, b) => a - b)) {
    const prev = out[out.length - 1];
    if (prev && prev.to === s) prev.to = s + 1;
    else out.push({ from: s, to: s + 1 });
  }
  return out;
}

/** A new film, look or edit (bake-preview.ts's effect, which must not come to depend on what it sets). */
export function startView(key: string, document: string) {
  const cache = files();
  const wait = untracked(bakeFirst);
  if (wait && (cache.document !== document || !key.startsWith(`${wait.composition}|`))) bakeFirst.set(null);
  cache.document = document;
  cache.keys = {};
  cache.unreadable.clear();
  bakeProgress.set(null);
  bakeView.set({ key, checking: true, baked: new Set(), live: new Set(), baking: null, request: null });
}
/** The completed files that still belong to this view. An older request may finish after a switch back to the same settings. */
export function checked(key: string, seconds: number[], pruned = false, keys: Record<number, string> = {}) {
  const v = bakeView();
  if (v.key !== key) return;
  files().keys = { ...keys };
  const baked = new Set(seconds.filter((s) => !files().unreadable.has(keys[s]!)));
  // A wait longer than the disk budget can hold must still be able to play: the evicted seconds play live.
  const previous = pruned ? [...v.live, ...v.baked] : [...v.live];
  const live = new Set(previous.filter((s) => !baked.has(s)));
  bakeView.set({ ...v, checking: false, baked, live });
}
export function baking(key: string, s: number, request: string) {
  const v = bakeView();
  if (v.key === key && v.request !== request) {
    bakeProgress.set(null);
    bakeView.set({ ...v, baking: s, request });
  }
}
export function endAttempt(key: string, request: string) {
  const v = bakeView();
  if (v.key === key && v.request === request) {
    bakeProgress.set(null);
    bakeView.set({ ...v, baking: null, request: null });
  }
}
/** Second s is done: baked, or (`live`) it cannot be baked here. */
export function baked(key: string, s: number, live = false, file?: string) {
  const v = bakeView();
  if (v.key !== key) return;
  if (file) files().keys[s] = file;
  const baked = new Set(v.baked);
  const fallback = new Set(v.live);
  if (live || files().unreadable.has(files().keys[s]!)) {
    baked.delete(s);
    fallback.add(s);
  } else {
    fallback.delete(s);
    baked.add(s);
  }
  bakeView.set({ ...v, baked, live: fallback, baking: v.baking === s ? null : v.baking });
}
export function decodedSecond(s: number, file: string, ok: boolean) {
  const v = bakeView();
  if (files().keys[s] !== file || v.baked.has(s) === ok) return;
  if (ok) files().unreadable.delete(file);
  else files().unreadable.add(file);
  baked(v.key, s, !ok);
}
/** Whether second s needs nothing more before it plays: baked, or it cannot be. */
export const ready = (v: BakeView, s: number) => v.baked.has(s) || v.live.has(s);
