import type { Point3, Under } from '../../core/pick-under.ts';
import type { CameraPoses } from '../../core/viewpoint.ts';
import type { InPage, PageLane } from '../../core/page-parts.ts';
import type { Box as Region } from '../../runtime/region.ts';

/** What a region holds (runtime/region.ts regionOf); codeLayers: the code layers it lies on when it picks nothing. */
export type Hit = { scene: string; layers: string[]; boxes: Record<string, Region>; codeLayers?: string[] };
/** An element drawn near what is picked, on the frame shown (core/near.ts): gap is edge to edge, composition pixels. */
/** text: the words a text draws; size: the picture an image shows, in its own pixels (what its card says of it). */
export type Near = { element: string; scene: string; box: Region; gap: number; text?: string; size?: [number, number]; t?: number };
/** A stage's `pick` (core/pick-under.ts `PickAnswer`): every element under the point, top first, with its box; what the
 * engine's stages say is drawn there and what holds each picked element (the DOM stage answers `layers` only). */
export type Picked = { scene: string; layers: { layer: string; box: Region; page?: true }[]; under?: Under[]; within?: Record<string, string[]> };
export type GeometryReply = Partial<Hit> & {
  type: string;
  seq?: number;
  near?: Near[];
  drawn?: Near[];
  picked?: Picked;
  values?: Record<string, unknown>;
  /** a `point`'s: the scene under it in the filming camera's space (core/pick-under.ts `pointUnder`) */
  point?: Point3 | null;
  /** a `parts`': what each page asked draws there, and where each of them is on the frame (core/page-parts.ts) */
  parts?: ({ inPage: InPage; at: Region[] } | null)[];
  lane?: PageLane;
  /** a `poses`': where each camera stands at the frames asked (core/viewpoint.ts `CameraPoses`) */
  poses?: CameraPoses;
};

// The Studio measures hit regions, nearby elements and drawn boxes one at a time on each stage.
// A timeout frees the next query; the old reply can still arrive. Reset retires the page's
// outstanding measurement and every request queued against the old document.
export function geometryQueries<T extends { type: string; seq?: number }>(late = 3000) {
  let generation = 0;
  let sequence = 0;
  let tail: Promise<unknown> = Promise.resolve();
  let pending: { type: string; seq: number; finish: (result: T | null) => void } | undefined;
  function ask(type: string, send: (seq: number) => boolean, wait = late): Promise<T | null> {
    const owner = generation;
    const run = () => {
      if (owner !== generation) return null;
      return new Promise<T | null>((resolve) => {
        const finish = (result: T | null) => {
          clearTimeout(timer);
          pending = undefined;
          resolve(result);
        };
        const timer = setTimeout(() => finish(null), type === 'pick' || type === 'point' ? 1500 : wait);
        const seq = ++sequence;
        pending = { type, seq, finish };
        try {
          if (!send(seq)) finish(null);
        } catch {
          // A native page can detach between checking its handle and dispatching.
          finish(null);
        }
      });
    };
    const answer = tail.then(run, run);
    tail = answer;
    return answer;
  }
  /** Drops what is asked and queued for a newer ask, which goes at once. */
  function reset() {
    generation++;
    pending?.finish(null);
  }
  return {
    ask,
    receive(m: T) {
      if (pending && pending.seq === m.seq && pending.type === m.type) pending.finish(m);
    },
    reset,
  };
}
