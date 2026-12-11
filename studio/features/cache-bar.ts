// What the timeline's cache bar draws: each stretch of the composition shown and where its picture is, from the baked
// frames state the play bar reads (bake-status.ts). A frame's own file is on disk; a frame without one that the
// preview holds is in memory; the second baking now is baking; what was drawn before an edit and is not drawn again yet
// is stale (its key no longer holds), until it is baked again. Nothing here is sent anywhere: it is this device's.
// Design: docs/decisions/timeline.md#cache-bar.
import type { PreviewFrames } from '../../core/preview-frames.ts';

/** What the bar reads of the preview's baked frames (bake-status.ts BakeView). */
export type BakeView = {
  key: string;
  checking: boolean;
  frameParts?: readonly PreviewFrames[];
  ram?: ReadonlySet<string>;
  baked: ReadonlySet<number>;
  baking: number | null;
};

export type CacheState = 'ram' | 'disk' | 'baking' | 'stale';
export type Stretch = { from: number; to: number; state: CacheState };

const join = (out: Stretch[], from: number, to: number, state: CacheState) => {
  const last = out.at(-1);
  if (last && last.state === state && Math.abs(last.to - from) < 1e-9) last.to = to;
  else out.push({ from, to, state });
};

/** The stretches of composition `name` that `v` knows of, in time order (frames when the bake reports them, else
 * seconds). */
export function cacheStretches(v: BakeView, name: string): Stretch[] {
  if (v.checking || !name || !v.key.startsWith(`${name}|`)) return [];
  const out: Stretch[] = [];
  if (v.frameParts) {
    for (const part of [...v.frameParts].sort((a, b) => a.second - b.second)) {
      const first = part.second * part.fps;
      for (const [i, file] of part.files.entries()) {
        const state = file ? 'disk' : v.ram?.has(part.missing?.[i] ?? '') ? 'ram' : null;
        if (state) join(out, (first + i) / part.fps, (first + i + 1) / part.fps, state);
      }
    }
  } else for (const s of [...v.baked].sort((a, b) => a - b)) join(out, s, s + 1, 'disk');
  if (v.baking !== null) {
    const shown = cut([{ from: v.baking, to: v.baking + 1, state: 'baking' }], out);
    out.push(...shown);
    out.sort((a, b) => a.from - b.from);
  }
  return out;
}

/** `these` less what `by` covers. */
export function cut(these: readonly Stretch[], by: readonly Stretch[]): Stretch[] {
  let left = these.map((s) => ({ ...s }));
  for (const b of by) {
    const next: Stretch[] = [];
    for (const s of left) {
      if (b.to <= s.from || b.from >= s.to) next.push(s);
      else {
        if (s.from < b.from) next.push({ ...s, to: b.from });
        if (b.to < s.to) next.push({ ...s, from: b.to });
      }
    }
    left = next;
  }
  return left;
}

/**
 * The bar as it is drawn: what `v` knows now, and, after an edit (the same composition, another key), what was drawn
 * before it and is not drawn again yet, as stale. `memory` is the bar's own, kept between calls.
 */
export function cacheBar(v: BakeView, name: string, memory: { key: string; last: Stretch[]; stale: Stretch[] }): Stretch[] {
  const now = cacheStretches(v, name);
  if (v.key !== memory.key) {
    const same = memory.key.startsWith(`${name}|`) && v.key.startsWith(`${name}|`);
    memory.stale = same ? [...memory.stale, ...memory.last.filter((s) => s.state !== 'baking')].map((s) => ({ ...s, state: 'stale' as const })) : [];
    memory.key = v.key;
  }
  if (!v.checking) memory.last = now;
  memory.stale = cut(memory.stale, now);
  return [...memory.stale, ...now].sort((a, b) => a.from - b.from);
}
