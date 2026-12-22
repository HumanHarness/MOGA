// `cut` on a track composition written in TSX (issue 1865; docs/decisions/timeline.md §5): many stretches of a clip's
// source taken out at once. Source times are seconds of the file (a transcript's word times are such seconds:
// core/transcript.ts), composition times are whole frames, as core/tsx-tracks.ts counts them. A cut takes out the
// stretch of time each range plays on the clip's own track and, with ripple, on every track that syncs (the clip's own
// sound separated onto a track of its own is cut with it), and closes the gap: the ripple delete of a range of time, made
// of the same takeOut and shiftAfter that overwrite and ripple are, so I4 to I7 hold as they do there. Pure:
// ops/registry/tsx-cut.ts reads the file and writes the tree this answers.
import { findElement } from './tsx-attr.ts';
import { refused } from './error-code.ts';
import { numberOf } from './tsx-time.ts';
import type { TsxEl, TsxTree } from './tsx-tree.ts';
import { valueOf } from './tsx-values.ts';
import { clipOf, fpsOf, lanes, moves, shiftAfter, takeOut, unlocked, type Clip } from './tsx-tracks.ts';

/** What a clip plays: its file, from `offset` seconds in, at a constant `speed`. */
export type Source = { file: string; offset: number; speed: number };

/** The file a Video or an Audio plays and how, or why its source times cannot be worked out. */
export function sourceOf(el: TsxEl): Source | { why: string } {
  if (el.tag !== 'Video' && el.tag !== 'Audio') return { why: `\`${el.id}\` is a ${el.tag}, which plays no file: cut a Video or an Audio` };
  const src = el.attrs.src === undefined ? null : valueOf(el.attrs.src);
  if (!src || src.kind !== 'text') return { why: `\`${el.id}\`'s src is not a path: write it as "media/<file>"` };
  if (el.attrs.time !== undefined) return { why: `\`${el.id}\`'s time is remapped, so its source times are not a straight line: cut it with split_element` };
  const offset = numberOf(el, 'offset') ?? 0;
  const speed = numberOf(el, 'speed') ?? 1;
  if (typeof offset !== 'number') return { why: `\`${el.id}\`'s offset is keyframed: cut it with split_element` };
  if (typeof speed !== 'number' || speed <= 0) return { why: `\`${el.id}\`'s speed changes over time: cut it with split_element` };
  return { file: src.text, offset, speed };
}

const elOf = (tree: TsxTree, c: Clip): TsxEl => {
  const f = findElement(tree, `${tree.root[0]!.id}/${c.track}/${c.id}`);
  if ('why' in f) throw refused(f);
  return f.el;
};

/** Seconds as an answer gives them: up to the millisecond, without trailing zeros. */
const sec = (s: number) => String(+s.toFixed(3));

/** A stretch of a clip's source to take out, in seconds of its file. */
export type SourceRange = { from: number; to: number };

export type Cut = {
  tree: TsxTree;
  /** The clip's parts that are left, in time order. */
  parts: string[];
  /** Every clip taken out whole, on any track. */
  removed: string[];
  /** Clips of other tracks cut or trimmed with it. */
  changed: string[];
  /** How many clips a ripple moved earlier. */
  moved: number;
  /** The stretches of the composition's clock taken out, in frames, in time order as they were before the cut. */
  spans: [number, number][];
  /** The ranges (by their place in the input) that lie wholly outside what the clip plays. */
  skipped: number[];
};

/** Many ranges of a clip's source taken out at once. The ranges may touch, overlap or run past the clip: they are cut
 * to what it plays and joined, and a range wholly outside it is skipped. Each becomes a span of whole frames on the
 * composition's clock. With ripple, each span is taken out of the clip's own track and every track that syncs and the
 * gap closed; without, only the clip is cut and the gaps stay. Refused when the clip is on a locked track, or a ripple
 * would change a locked track. */
export function cutSource(tree: TsxTree, name: string, ranges: SourceRange[], ripple = true): Cut {
  const fps = fpsOf(tree);
  const { clip, lane } = clipOf(tree, name);
  unlocked(lane, clip.id, 'the cut');
  const src = sourceOf(elOf(tree, clip));
  if ('why' in src) throw refused(src);
  ranges.forEach((r, k) => {
    if (!Number.isFinite(r.from) || !Number.isFinite(r.to) || !(r.from < r.to))
      throw new Error(`range ${k + 1} (${r.from} to ${r.to}) is not a stretch of time: from comes before to`);
  });
  // a moment of the source to the frame of the composition it shows on
  const at = (s: number) => clip.from + Math.round(((s - src.offset) / src.speed) * fps + 1e-9);
  const skipped: number[] = [];
  const raw: [number, number][] = [];
  ranges.forEach((r, k) => {
    const [a, b] = [Math.max(clip.from, at(r.from)), Math.min(clip.to, at(r.to))];
    if (a < b) raw.push([a, b]);
    else skipped.push(k);
  });
  if (!raw.length) {
    const played = ((clip.to - clip.from) / fps) * src.speed;
    throw new Error(`none of the ranges is in what \`${clip.id}\` plays: ${sec(src.offset)} to ${sec(src.offset + played)} s of ${src.file}`);
  }
  raw.sort((x, y) => x[0] - y[0]);
  const spans: [number, number][] = [];
  for (const [a, b] of raw) {
    const last = spans.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else spans.push([a, b]);
  }
  let t = tree;
  const mine = new Set([clip.id]);
  const removed = new Set<string>();
  const changed = new Set<string>();
  const shifted = new Set<string>();
  // earliest first, each span where the ones before it left it: the clip's later parts are cut from the part after the
  // last cut, so they are named in the order they play (a-2, a-3, …)
  let gone = 0;
  for (const [a0, b0] of spans) {
    const [a, b] = [a0 - gone, b0 - gone];
    const tracks = ripple ? lanes(t).filter((l) => moves(l, lane.id)) : [lane];
    for (const l of tracks) {
      const out = takeOut(t, l.id, a, b, ripple ? new Set() : new Set(l.clips.map((c) => c.id).filter((id) => !mine.has(id))));
      t = out.tree;
      for (const [x, part] of out.split) if (mine.has(x)) mine.add(part);
      for (const id of out.removed) removed.add(id);
      for (const id of out.changed) if (!mine.has(id)) changed.add(id);
    }
    if (!ripple) continue;
    const sh = shiftAfter(t, lane.id, b, a - b, new Set());
    t = sh.tree;
    for (const id of sh.changed) shifted.add(id);
    gone += b - a;
  }
  const left = lanes(t)
    .find((l) => l.id === lane.id)!
    .clips.filter((c) => mine.has(c.id) && !removed.has(c.id));
  for (const id of mine) changed.delete(id);
  return {
    tree: t,
    parts: left.map((c) => c.id),
    removed: [...removed],
    changed: [...changed].filter((id) => !removed.has(id)),
    moved: [...shifted].filter((id) => !mine.has(id)).length,
    spans,
    skipped,
  };
}
