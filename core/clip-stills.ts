// Which stills a video clip on the timeline shows, and at which of its file's times (docs/decisions/timeline.md#stills,
// #2164). The Studio lays a clip's bar out in slots about as wide as a still at the lane's height; each slot asks for a
// time of the file near its middle. Those times come from a ladder fixed per file, never from the slot's own middle,
// so a zoom or a scroll asks again for times already made and a still made once serves every zoom, clip and window:
// - the slot's middle goes to the nearest point of a grid that doubles per zoom level (LADDER_BASE × 2^level, the
//   smallest step at least the slot's span). A grid point at one level is one at every finer level, and slots are
//   closer together than the grid's points, so zooming in asks again for every time zooming out asked for;
// - that point goes to the file's key frame nearest it (a sync sample: it decodes alone), the fast kind, when one lies
//   within half a slot of it; else the point itself is decoded exactly.
// Every frame of an intra-only file (ProRes, a stills sequence) is a key frame: its times snap to whole frames.

/** The finest step of the ladder, in seconds of the file. */
export const LADDER_BASE = 1 / 8;
/** The coarsest: past it a slot asks for a grid point every 2^LADDER_TOP × LADDER_BASE seconds (about 68 minutes). */
const LADDER_TOP = 15;

/** What the ladder of a file is made from: its key frames' times (seconds from its first frame, ascending), or, for a
 * file whose every frame is a key frame, its frame rate plus actual key times when the rate varies; and its length. */
export type FileLadder = { keys?: number[]; intra?: number; lastFrame?: number; duration: number };

/** A time asked of a file: `key` when it is a key frame's (decoded alone), else a grid point decoded exactly. */
export type Asked = { t: number; key: boolean };

/** The ladder's step for slots spanning `span` seconds of the file: the smallest LADDER_BASE × 2^level at least span. */
export function stepOf(span: number): number {
  let g = LADDER_BASE;
  for (let level = 0; g < span && level < LADDER_TOP; level++) g *= 2;
  return g;
}

/** The index of the first of `sorted` at or after `t`. */
export function after(sorted: readonly number[], t: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The one of `sorted` nearest `t`, if any lies within `within` of it. */
export function nearest(sorted: readonly number[], t: number, within: number): number | undefined {
  const i = after(sorted, t);
  const a = sorted[i - 1];
  const b = sorted[i];
  const best = a === undefined ? b : b === undefined ? a : t - a <= b - t ? a : b;
  return best !== undefined && Math.abs(best - t) <= within ? best : undefined;
}

/** The time asked for a slot whose middle shows `mid` s of the file and which spans `span` s of it. */
export function askedFor(f: FileLadder, mid: number, span: number): Asked {
  // An exact seek after the last presentation timestamp returns no picture.
  const last = Math.max(0, f.lastFrame ?? f.duration - (f.intra ? 1 / f.intra : 1e-3));
  const t = Math.min(last, Math.max(0, mid));
  if (f.intra) {
    if (f.keys?.length) {
      // The frame on screen started at or before t, even across a long hold.
      const i = after(f.keys, t);
      return { t: f.keys[i] === t ? t : (f.keys[i - 1] ?? f.keys[0]!), key: true };
    }
    if (t === f.lastFrame) return { t, key: true };
    return { t: Math.min(last, Math.floor(t * f.intra + 1e-6) / f.intra), key: true };
  }
  // the grid point first, then the key frame nearest it: both depend on the zoom level only, so the same times come
  // back whichever slot asks, and a coarser level's are among a finer one's
  const g = stepOf(span);
  const point = Math.min(last, Math.round(Math.max(0, mid) / g) * g);
  const k = f.keys?.length ? nearest(f.keys, point, span / 2) : undefined;
  return k !== undefined ? { t: k, key: true } : { t: point, key: false };
}

/** The most stills one ask carries: ops/clip-stills.ts makes at most that many before it lets other work go first. */
export const BATCH = 12;

/** The key frame a grid point at `t` is decoded from: the index of the last of `keys` at or before it, or -1 when the
 * file's key frames are not known (each grid point is then decoded on its own). */
export function keyBefore(keys: readonly number[] | undefined, t: number): number {
  return keys?.length ? after(keys, t + 1e-9) - 1 : -1;
}

/**
 * The next ask out of what is owed (most pressing first): its key frames, which decode alone, when any are owed; else
 * the grid points decoded from the same key frame as the first owed, which one decoder pass reads together
 * (ops/clip-stills.ts). Never both, so an answer waits on one kind of work: a few key frames, or one pass from a key
 * frame, not grid points spread over the whole view. At most BATCH, in the order owed.
 */
export function nextAsk(owed: readonly Asked[], f: FileLadder): Asked[] {
  const seen = new Set<number>();
  const list = owed.filter((a) => !seen.has(a.t) && seen.add(a.t));
  const keys = list.filter((a) => a.key);
  if (keys.length) return keys.slice(0, BATCH);
  const first = list[0];
  if (!first) return [];
  const from = keyBefore(f.keys, first.t);
  return (from < 0 ? [first] : list.filter((a) => keyBefore(f.keys, a.t) === from)).slice(0, BATCH);
}

/** A slot of a clip's bar: where it is drawn (px from the bar's left), and the time of the file it asks for. */
export type Slot = { left: number; width: number; asked: Asked };

/**
 * The slots of a clip `width` px wide showing its file from `from` s at `speed` (file seconds per second of the
 * composition), `perPx` seconds of the composition to a pixel, each slot `slot` px wide; only those between `shown[0]`
 * and `shown[1]` px of the bar (what is on screen), nearest `focus` px first (the playhead's place on the bar). Slots
 * are counted from the bar's left at fixed places, so a scroll moves them with the bar and asks for nothing new.
 */
export function slotsOf(
  f: FileLadder,
  o: { width: number; from: number; speed: number; perPx: number; slot: number; shown: [number, number]; focus?: number },
): Slot[] {
  if (!(o.width > 0) || !(o.slot > 0) || !(o.perPx > 0) || o.speed === 0) return [];
  const span = Math.abs(o.speed) * o.perPx * o.slot;
  const first = Math.max(0, Math.floor(o.shown[0] / o.slot));
  const last = Math.min(Math.ceil(o.width / o.slot), Math.ceil(o.shown[1] / o.slot));
  const out: Slot[] = [];
  for (let i = first; i < last; i++) {
    const left = i * o.slot;
    const width = Math.min(o.slot, o.width - left);
    const mid = o.from + (left + width / 2) * o.perPx * o.speed;
    out.push({ left, width, asked: askedFor(f, mid, span) });
  }
  const focus = o.focus;
  if (focus !== undefined) out.sort((a, b) => Math.abs(a.left + a.width / 2 - focus) - Math.abs(b.left + b.width / 2 - focus));
  return out;
}

/** The ladder of a file from its packets' key flags and times (seconds from its first frame, in presentation order):
 * intra when every packet is a key frame. */
export function ladderOf(times: number[], keyed: boolean[], duration: number, fps?: number): FileLadder {
  const all = keyed.length > 0 && keyed.every(Boolean);
  // Packets may arrive in decode order, and the last frame can have a different duration.
  const lastFrame = times.reduce((latest, t) => Math.max(latest, t), 0);
  if (all && fps) {
    // Keep the constant-rate reply small. An average alone cannot locate a variable-rate frame.
    const regular = times.every((t, i) => Math.abs(t * fps - i) <= 1e-6);
    return { intra: fps, duration, lastFrame, ...(regular ? {} : { keys: times.toSorted((a, b) => a - b) }) };
  }
  const keys = times.filter((_, i) => keyed[i]).sort((a, b) => a - b);
  return { keys, duration, ...(times.length ? { lastFrame } : {}) };
}
