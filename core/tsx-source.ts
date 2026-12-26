// A composition placed in another one, as a clip plays it (docs/decisions/timeline.md#clips): which composition it is,
// where its whole length lies on the clock of the one it is placed in, and how far its ends can be trimmed. As in After
// Effects, a trim stops at its first and last frame, since nothing is drawn past them; one whose time or speed is keyed
// plays on a curve and is not held. Pure: `lengthOf` reads the placed file's length.
import { coded } from './error-code.ts';
import { elementAt } from './tsx-attr.ts';
import { clockPath } from './tsx-tracks.ts';
import { numberOf, windowOf } from './tsx-time.ts';
import { importedFile, type TsxTree } from './tsx-tree.ts';

/** A composition's length in seconds by its file (`compositions/intro.tsx`); undefined when it cannot be read. */
export type LengthOf = (file: string) => number | undefined;
/** Where a placed composition's own time 0 and its end fall, in seconds of the composition it is placed in. */
export type SourceSpan = { start: number; end: number };

const NAME = /^compositions\/(.+)\.tsx$/;
const EPS = 1e-4;

/** The composition the element at `path` (its ids from the root) of the file `rel` places, and its whole length on the
 * clock where that can be worked out; null for any other element. A track's clip that wraps one (core/tsx-tracks.ts
 * clockPath) is read at what carries its time. */
export function placedAt(tree: TsxTree, rel: string, path: string[], lengthOf: LengthOf): { composition: string; source?: SourceSpan } | null {
  const own = elementAt(tree, path);
  if (!own) return null;
  const onTrack = path.length === 3 && elementAt(tree, path.slice(0, 2))?.tag === 'Track';
  const chain = onTrack ? clockPath(own) : [own];
  const el = chain.at(-1)!;
  const file = importedFile(tree, rel, el.tag);
  const composition = NAME.exec(file ?? '')?.[1];
  if (!file || !composition) return null;
  const at = windowOf(tree, [...path, ...chain.slice(1).map((e) => e.id)], true);
  const speed = numberOf(el, 'speed') ?? (el.attrs.speed === undefined ? 1 : null);
  const offset = numberOf(el, 'offset') ?? (el.attrs.offset === undefined ? 0 : null);
  const length = lengthOf(file);
  if ('why' in at || el.attrs.time !== undefined || !speed || speed < 0 || offset === null || length === undefined) return { composition };
  const start = at.start - offset / speed;
  return { composition, source: { start: +start.toFixed(6), end: +(start + length / speed).toFixed(6) } };
}

/** The first frame's start and the last frame's end a trim can reach: whole frames with something of the source in them. */
export const sourceEdges = (s: SourceSpan, fps: number): SourceSpan => ({
  start: Math.ceil(s.start * fps - EPS) / fps,
  end: Math.ceil(s.end * fps - EPS) / fps,
});

/** Where a clip's edge dragged to `to` stops: at its source's first or last frame, or where the edge is when it is past
 * that already (it can come back, never go further out). */
export function heldBySource(clip: { start: number; end: number; source?: SourceSpan }, edge: 'head' | 'tail', to: number, fps: number): number {
  if (!clip.source) return to;
  const s = sourceEdges(clip.source, fps);
  return edge === 'head' ? Math.max(to, Math.min(s.start, clip.start)) : Math.min(to, Math.max(s.end, clip.end));
}

/** Refuses a trim (`before` to `after`) that takes the edge of a placed composition further past its first or last frame. */
export function insideSource(before: TsxTree, after: TsxTree, rel: string, paths: string[][], edge: 'head' | 'tail', lengthOf: LengthOf): void {
  const fps = numberOf(after.root[0]!, 'fps') ?? 30;
  // how far past its source the edge is, in seconds; the clip's window and its source both move with a ripple
  const past = (tree: TsxTree, path: string[]): number => {
    const source = placedAt(tree, rel, path, lengthOf)?.source;
    const at = source && windowOf(tree, path, true);
    if (!source || !at || 'why' in at) return 0;
    const s = sourceEdges(source, fps);
    return Math.max(0, edge === 'head' ? s.start - at.start : at.end - s.end);
  };
  for (const path of paths) {
    const now = past(after, path);
    if (now > EPS && now > past(before, path) + EPS)
      throw coded(
        'timeline/source_bounds',
        { id: path.at(-1)! },
        `\`${path.at(-1)}\` would show past the ${edge === 'head' ? 'start' : 'end'} of the composition it places, by ${+now.toFixed(3)} s: trim it less`,
      );
  }
}
