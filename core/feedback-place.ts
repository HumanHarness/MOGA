// Where a piece of feedback is now (docs/decisions/feedback.md §3, §5, §6, §12): its time worked out from the target it
// was said about, which of its targets are gone or rebuilt, whether it has lapsed, and whether it falls outside its
// composition or its clip. Pure: the composition as it is now comes in as a World.
import { targetPath, type FeedbackShape, type Target } from './feedback-targets.ts';

/** An element as it is now. Times are on the home composition's clock, keyframe times on the element's (from its start). */
export type ElementNow = {
  kind: string;
  start: number;
  end: number;
  /** Where its own clock starts: start less what it skips of what it plays. */
  clockStart: number;
  /** The times of one value's keyframes, from the element's start (none: the value has none). */
  keys: (value: string) => number[];
};

/** The home composition as it is now. */
export type World = {
  /** The home is still there. */
  home: boolean;
  duration: number;
  /** Half a frame: keyframe times closer than this are the same keyframe. */
  near: number;
  /** An element by its path after the home: `hero`, or `intro/hero` inside the composition element `intro`. */
  element: (path: string) => ElementNow | undefined;
  /** A node of a layer, by the layer's id and its own: its layer when it is there (none in a document with no nodes). */
  node?: (layer: string, node: string) => ElementNow | undefined;
};

/** One target as it is now: gone (what it names is not there, or is of another kind), rebuilt (removed by an edit and
 * there again, of the same kind), or fell back (keyframes no longer at their times: the value as a whole). */
export type TargetNow = { target: Target; gone?: true; rebuilt?: true; fellBack?: true };

export type Placed = {
  t: number;
  to?: number;
  targets: TargetNow[];
  /** Open, and every target with a path is gone, or the home is. */
  lapsed: boolean;
  /** Past the home's end, or outside the clip of the element it follows. */
  outside?: 'end' | 'clip';
};

type Shape = FeedbackShape & { status?: 'open' | 'resolved' };

/** What a target names now, if it is there and of the kind it was said about. */
function thingOf(g: Target, w: World): ElementNow | undefined {
  if (!w.home) return undefined;
  if ('node' in g) {
    const parts = g.node.split('/');
    return parts.length >= 3 ? w.node?.(parts.at(-2)!, parts.at(-1)!) : undefined;
  }
  const path = targetPath(g);
  if (path === undefined) return undefined;
  const e = w.element(path.slice(path.indexOf('/') + 1));
  if (!e) return undefined;
  if ('element' in g && g.kind !== undefined && g.kind !== e.kind) return undefined;
  return e;
}

/** Keyframes of a keys target still at their times. */
const keysThere = (g: Extract<Target, { keys: string }>, e: ElementNow, near: number) =>
  (g.at ?? []).filter((a) => e.keys(g.value).some((k) => Math.abs(k - a) < near));

/**
 * Where it is now. `was` is the time it was last worked out at (the record's own moment): where it stays when the
 * target it follows is gone.
 */
export function placeFeedback(s: Shape, was: { t: number; to?: number }, w: World): Placed {
  const targets: TargetNow[] = s.targets.map((target) => {
    if ('region' in target) return { target };
    const e = thingOf(target, w);
    if (!e) return { target, gone: true };
    const rebuilt = 'element' in target && target.removed ? { rebuilt: true as const } : {};
    if ('keys' in target && target.at?.length && !keysThere(target, e, w.near).length) return { target, fellBack: true, ...rebuilt };
    return { target, ...rebuilt };
  });
  const linked = targets.filter((x) => !('region' in x.target));
  const lapsed = s.status !== 'resolved' && (!w.home || (linked.length > 0 && linked.every((x) => x.gone)));
  let t = was.t;
  let to = was.to;
  let clip: ElementNow | undefined;
  if ('clock' in s.time) {
    t = s.time.clock.t;
    to = s.time.clock.to;
  } else {
    const anchor = targets[s.time.from];
    const e = anchor && !anchor.gone && !anchor.fellBack ? thingOf(anchor.target, w) : undefined;
    if (e && anchor && 'keys' in anchor.target) {
      const there = keysThere(anchor.target, e, w.near);
      t = e.start + Math.min(...there);
      const last = e.start + Math.max(...there);
      to = last > t ? last : undefined;
    } else if (e) {
      t = e.clockStart + (s.time.offset ?? 0);
      to = s.time.length ? t + s.time.length : undefined;
      clip = e;
    }
  }
  const round = (n: number) => +n.toFixed(3);
  const outside = w.home && t > w.duration ? 'end' : clip && (t < clip.start || t > clip.end) ? 'clip' : undefined;
  return { t: round(t), ...(to !== undefined ? { to: round(to) } : {}), targets, lapsed, ...(outside ? { outside } : {}) };
}
