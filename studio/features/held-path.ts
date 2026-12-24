// A keyframe's square on the motion path dragged on the frame (motion-path.tsx): the `path` adapter of held-value.ts.
// While it is dragged the path bends to the square's new place and the stage draws the element along it (the keyframe's
// x and y tuned, Comp::tune's `{ key: { at, value } }`); letting go writes one transform_elements at that keyframe's
// time, against the version the timeline's rows were read at, and the stage keeps drawing it until it has loaded the
// write. Design: docs/decisions/timeline.md §7.20, docs/decisions/studio.md#held-values.
import { invert, type Mat, type Pt } from '../../core/preview-boxes.ts';
import { sampler, type NowStop } from './param-now';
import type { Tokens } from '../../core/types.ts';
import { refresh, tell, playhead } from '../store';
import { here } from '../scope';
import { held, picture, type Adapter } from './held-stage';
import { errorWords } from './error-words';
import { writeOnRows } from './own-writes';

/** One axis's keyframe at a square: its prop, its moment as the source writes it (from the element's start) and value. */
export type AxisKey = { prop: string; at: number; value: number; insert?: boolean; stops?: NowStop[] };
/** Where the picked element's anchor travels: a point per frame and its keyframes (composition seconds), in frame
 * pixels, with the x and y keyframes each square stands for. */
export type MotionPath = {
  id: string;
  start?: number;
  tokens?: Tokens;
  theme?: string;
  parent: Mat;
  points: Pt[];
  keys: { t: number; at: Pt; x?: AxisKey; y?: AxisKey }[];
};

/** A square pressed: the path as pressed, which keyframe, where the pointer took it, the composition and its rows'
 * version. Its held value is how far it has moved on the frame (frame pixels). */
export type PathDrag = { path: MotionPath; key: number; composition: string; version: string | null };

/** The square's x and y moved by `by` on the frame: each one's value and, where it has keyframes, all of them with it. */
export function movedKeys(d: PathDrag, by: Pt): { axis: AxisKey; value: number; stops: NowStop[] }[] {
  const key = d.path.keys[d.key]!;
  // the move on the frame in the element's parent space, where its x and y are
  const m = invert(d.path.parent);
  const local: Pt = m ? [m[0] * by[0] + m[2] * by[1], m[1] * by[0] + m[3] * by[1]] : by;
  return [key.x, key.y].flatMap((axis, i) => {
    if (!axis || !local[i]) return [];
    const value = axis.value + local[i]!;
    const stops = axis.stops ?? [];
    if (!stops.length) return [{ axis, value, stops }];
    return [
      {
        axis,
        value,
        stops: axis.insert ? [...stops, { t: axis.at, v: value }].sort((a, b) => a.t - b.t) : stops.map((s) => (s.t === axis.at ? { ...s, v: value } : s)),
      },
    ];
  });
}

export function pathHeld(d: PathDrag, show: (by: Pt) => void): Adapter {
  const w = here();
  const key = d.path.keys[d.key]!;
  return picture({
    key: `path:${d.path.id}:${key.t}`,
    doc: () => [0, 0],
    draw: (v) => {
      const by = v as Pt;
      show(by);
      const over: Record<string, unknown> = {};
      for (const { axis, value, stops } of movedKeys(d, by)) {
        if (!stops.length) {
          over[axis.prop] = value;
          continue;
        }
        const still = sampler(stops, d.path.tokens ?? {}, d.path.theme ?? '')(playhead() - (d.path.start ?? 0));
        over[axis.prop] = { key: { at: axis.at, value, insert: axis.insert }, still };
      }
      return Object.keys(over).length ? { [d.path.id]: over } : {};
    },
    write: (v) => {
      const by = v as Pt;
      if (!by[0] && !by[1]) return Promise.resolve(true);
      return writeOnRows(
        'transform_elements',
        {
          composition: d.composition,
          elements: [d.path.id],
          at: +key.t.toFixed(4),
          move: { x: by[0], y: by[1] },
          spaces: { [d.path.id]: d.path.parent },
          ...(d.version ? { base: d.version } : {}),
        },
        w,
      ).then(
        () => (void w.run(refresh), true),
        (e: unknown) => (w.run(() => tell(errorWords(e))), false),
      );
    },
    drop: () => show([0, 0]),
    undraw: () => {
      show([0, 0]);
    },
  });
}

/** The square moved by `by` on the frame: drawn, nothing written. */
export const holdPath = (d: PathDrag, by: Pt, show: (by: Pt) => void) => held().hold(pathHeld(d, show), by);
/** Let go: written once, when it moved. */
export const dropPath = (d: PathDrag, show: (by: Pt) => void) => held().commit(pathHeld(d, show).key);
/** The drag given up (Escape): the keyframe stays where it was. */
export const cancelPath = (d: PathDrag, show: (by: Pt) => void) => held().cancel(pathHeld(d, show).key);
