// What the preview works out for a frame before it draws it (each element's values at that time: keyframes eased,
// tokens resolved, the camera), kept for the frames around and ahead of the playhead, so playing a stretch again, or
// jumping back into it, draws without working it out again. Frames ahead are worked out before they are needed: while
// the preview stands still, and in the time a frame leaves over while it plays. Pure values of a document and a theme:
// a new document (every edit loads one) gets a new cache, and a theme change empties it. The frame ring is kept by
// distance from the playhead, the frames behind it given up first (as WeftCut's FrameRing keeps 1 s ahead, 0.5 s
// behind: apps/desktop/src/renderer/render/decoder/FrameRing.ts).

export class FrameCache<V> {
  private frames = new Map<number, Map<object, V>>();
  private size = 0;
  /** The time last asked for: where the playhead is. */
  private now = 0;
  hits = 0;
  misses = 0;
  readonly most: number;
  readonly behind: number;
  /**
   * @param most values kept at most (all frames together)
   * @param behind how much farther a frame behind the playhead counts than one as far ahead of it
   */
  constructor(most = 20000, behind = 2) {
    this.most = most;
    this.behind = behind;
  }
  /** The value of `key` at time t: kept, or made now and kept. */
  at(t: number, key: object, make: () => V): V {
    let f = this.frames.get(t);
    if (!f) this.frames.set(t, (f = new Map()));
    let v = f.get(key);
    if (v !== undefined) {
      this.hits++;
      return v;
    }
    v = make();
    f.set(key, v);
    this.size++;
    this.misses++;
    if (this.size > this.most) this.trim(t);
    return v;
  }
  /** Whether time t has anything kept yet. */
  has(t: number) {
    return this.frames.has(t);
  }
  /** Where the playhead is: what is kept is judged by its distance from here. */
  near(t: number) {
    this.now = t;
  }
  /** Gives up the frames farthest from the playhead (those behind it first) until a quarter of the room is free; never
   * `keep`, the frame being worked out. */
  private trim(keep: number) {
    const far = (t: number) => (t < this.now ? (this.now - t) * this.behind : t - this.now);
    const order = [...this.frames.keys()].sort((a, b) => far(b) - far(a));
    for (const t of order) {
      if (this.size <= this.most * 0.75) break;
      if (t === keep) continue;
      this.size -= this.frames.get(t)!.size;
      this.frames.delete(t);
    }
  }
  clear() {
    this.frames.clear();
    this.size = 0;
  }
  get count() {
    return this.size;
  }
}

/**
 * Works out frames ahead of the playhead while the page has nothing else to do: `warm(n)` for frame n, n + 1, … up to
 * `ahead` frames, in slices of at most `slice` ms, so a frame asked for meanwhile is not held up. A new start (the
 * playhead moved, playing began) drops the old one.
 */
export function prefetcher(warm: (n: number) => void, opts: { ahead: number; slice?: number; now?: () => number; later?: (f: () => void) => void }) {
  const now = opts.now ?? (() => performance.now());
  const later = opts.later ?? ((f: () => void) => void setTimeout(f, 0));
  const slice = opts.slice ?? 6;
  let gen = 0;
  return {
    /** From frame n on. */
    start(n: number) {
      const mine = ++gen;
      let k = n;
      const run = () => {
        if (mine !== gen) return;
        const end = now() + slice;
        while (k < n + opts.ahead && now() < end) warm(k++);
        if (k < n + opts.ahead) later(run);
      };
      later(run);
    },
    stop() {
      gen++;
    },
  };
}
