// What the preview knows of its baked seconds (studio/features/bake-preview.ts), per window: which seconds of the
// composition shown are baked as it is now, which one is baking, and what bake, then play waits for (bake-buffer.ts). The play bar draws the
// baked seconds on its track ahead of the playhead, as a video player draws what it has buffered (preview-time.tsx).
import { mergeFramePart, frameCoverage, type PreviewFrames } from '../../core/preview-frames.ts';
import { untracked } from 'nsh';
import { perScope, scoped } from '../scope';
import { heardPace } from './live-pace';

export type BakeView = {
  /** The composition, theme and look the seconds are for, and the edit they are for (a new one starts empty). */
  key: string;
  /** The range, count and playback wait for the disk check to confirm this variant. */
  checking: boolean;
  frameParts?: PreviewFrames[];
  ram?: ReadonlySet<string>;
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
export type BakeProgress = { composition: string; second: number; share: number; request?: string; framePart?: PreviewFrames };
export const bakeProgress = scoped<BakeProgress | null>(null);
export function heardBake(e: BakeProgress) {
  const v = bakeView();
  if (e.request && e.request === v.request && e.second === v.baking) {
    bakeProgress.set(e);
    if (e.framePart) {
      publishFrames(v.key, [e.framePart]);
      return e.framePart;
    }
  }
}

/** The baked stretches of a composition (seconds, joined where they meet), for the play bar. */
export function bakedRanges(v: BakeView, name: string): { from: number; to: number }[] {
  if (v.checking || !name || !v.key.startsWith(`${name}|`)) return [];
  if (v.frameParts) return frameCoverage(v.frameParts, v.ram);
  const out: { from: number; to: number }[] = [];
  for (const s of [...v.baked].sort((a, b) => a - b)) {
    const prev = out[out.length - 1];
    if (prev && prev.to === s) prev.to = s + 1;
    else out.push({ from: s, to: s + 1 });
  }
  return out;
}

export function publishFrames(key: string, parts: PreviewFrames[], replace = false) {
  const v = bakeView();
  if (key !== v.key) return;
  const merged = new Map((replace ? [] : (v.frameParts ?? [])).map((p) => [p.second, p]));
  for (const p of parts) {
    const old = merged.get(p.second);
    merged.set(p.second, mergeFramePart(p, old));
  }
  bakeView.set({ ...v, frameParts: [...merged.values()] });
}
export const repairFrames = perScope(() => ({
  queue: null as ((s: number) => void) | null,
  need: null as ((n: number, segment: string) => void) | null,
  /** Bakes a second bake, then play waits for (bake-buffer.ts). */
  ask: null as ((s: number) => void) | null,
}));
export function missingFrame(second: number, segment: string, i: number, file: string) {
  const v = bakeView();
  const p = v.frameParts?.find((p) => p.second === second && p.segment === segment);
  if (!p || p.files[i] !== file) return;
  const files = [...p.files];
  files[i] = null;
  publishFrames(
    v.key,
    v.frameParts!.map((part) => (part === p ? { ...p, files } : part)),
    true,
  );
  baked(v.key, second, true);
  repairFrames().queue?.(second);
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

export function previewCacheMessage(m: {
  type: string;
  ids?: string[];
  n?: number;
  second?: number;
  segment?: string;
  i?: number;
  file?: string;
  key?: string;
  ok?: boolean;
  frames?: number;
  skipped?: number;
}) {
  if (m.type === 'ram-only' && Array.isArray(m.ids)) bakeView.set({ ...bakeView(), ram: new Set(m.ids) });
  else if (m.type === 'frame-need' && m.n !== undefined && m.segment) repairFrames().need?.(m.n, m.segment);
  else if (m.type === 'frame-missing' && m.second !== undefined && m.i !== undefined && m.file && m.segment) missingFrame(m.second, m.segment, m.i, m.file);
  else if (m.type === 'baked-second' && m.second !== undefined && m.key) decodedSecond(m.second, m.key, !!m.ok);
  else if (m.type === 'pace') heardPace(m);
  else return false;
  return true;
}
