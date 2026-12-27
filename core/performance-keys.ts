// FR1.1. Keep the delivered times until the keys reach the element. A retake replaces a stretch of the
// recording, never the recording itself. The engine's ordinary numeric keys are enough for both moves and steps.
import { atWritten, valueOf, type Stop } from './tsx-values.ts';

type Point = { ms: number; kind: 'down' | 'move' | 'up'; x: number; y: number; pressure?: number } | { ms: number; kind: 'cc'; value: number };
type Take = { from: number; to: number; points: Point[] };
export type PerformanceInput = {
  takes: Take[];
  channel: 'x' | 'y' | 'pressed' | 'pressure' | 'cc';
  low?: number;
  high?: number;
  glideMs?: number;
};

// Bound both conversion work and the size of the generated attribute, even for overlapping takes.
export const MAX_POINTS = 65536;

type Key = { ms: number; value: number; hold?: boolean };

function keysOf({ from, to, points }: Take, channel: PerformanceInput['channel'], glide: number): Key[] {
  if (from >= to || points[0].ms !== from) throw new Error('Each take starts with a point at from and ends later');
  const keys: Key[] = [];
  let pressed = false;
  for (const p of points) {
    const last = keys.at(-1);
    if (p.ms > to || (last && p.ms < last.ms)) throw new Error('Keep points in time order within the take');
    if (p.kind === 'cc') {
      if (channel !== 'cc') throw new Error('Choose channel cc for a MIDI controller');
      keys.push({ ms: p.ms, value: p.value / 127, hold: true });
      continue;
    }
    if (channel === 'cc') throw new Error('Channel cc needs MIDI controller points only');
    if ((p.kind === 'down') === pressed) throw new Error('Start a stroke with down, then move or up. Release before pressing again');
    pressed = p.kind !== 'up';
    const value = channel === 'pressed' ? Number(pressed) : channel === 'pressure' && !pressed ? 0 : p[channel];
    if (value === undefined) throw new Error('Record pressure at every down and move to use pressure');
    const hold = p.kind === 'down' || channel === 'pressed' || (channel === 'pressure' && !pressed) || glide === 0;
    // After a gap the pointer rests until the final glide. No glide crosses a release into the next stroke.
    if (last && !hold && p.ms - glide > last.ms) keys.push({ ms: p.ms - glide, value: last.value });
    keys.push({ ms: p.ms, value, hold });
  }
  // The last event at the initial instant wins too (the engine holds the very first key through its time).
  const first = keys.findLastIndex((k) => k.ms === from);
  const run = keys.slice(first);
  // A move at the same instant wins the value, but must keep the press's step into the take.
  run[0].hold = true;
  // A pointer move never changes the press state. Keep only actual switches on a discrete channel.
  return channel === 'pressed' || channel === 'cc' ? run.filter((k, i) => !i || k.value !== run[i - 1].value) : run;
}

/** Cut a run of keys just before ms. If a move crosses the cut, pin its value there. The next key
 * at the very same time can then jump to the new value without changing the approach to it. */
function before(keys: Key[], ms: number): Key[] {
  const i = keys.findIndex((k) => k.ms >= ms);
  if (i < 0) return keys;
  const left = keys.slice(0, i);
  const a = left.at(-1);
  const b = keys[i];
  if (a && !b.hold) left.push({ ms, value: between(a, b, ms) });
  return left;
}

function between(a: Key, b: Key, ms: number): number {
  if (b.hold || ms === a.ms) return a.value;
  if (ms === b.ms) return b.value;
  return a.value + ((ms - a.ms) / (b.ms - a.ms)) * (b.value - a.value);
}

/** Resume the earlier take at ms, including a step at that exact instant. */
function after(keys: Key[], ms: number): Key[] {
  const i = keys.findLastIndex((k) => k.ms <= ms);
  const next = keys[i + 1];
  const value = next ? between(keys[i], next, ms) : keys[i].value;
  return [{ ms, value, hold: true }, ...keys.slice(i + 1)];
}

type Mapping = Omit<PerformanceInput, 'takes'>;

function mappedKeys(keys: Key[], { low = 0, high = 1 }: Mapping): Stop[] {
  if (!Number.isFinite(high - low)) throw new Error('Choose a finite range');
  return keys.map(({ ms, value, hold }) => ({
    at: ms / 1000,
    value: value === 1 ? high : low + (high - low) * value,
    ...(hold ? { ease: 'hold' } : {}),
  }));
}

// Keep the full precision of the recording and of keys outside the take. `frames`: the fps the list's times count in
// when they are written in frames, as the ones it had stay.
export function recordingSource(stops: Stop[], frames?: number) {
  const written = stops.map(
    ({ at, value, ease }) => `{at: ${JSON.stringify(atWritten(at, frames))}, value: ${value}${ease === undefined ? '' : ', ease: ' + JSON.stringify(ease)}}`,
  );
  return { value: `{[${written.join(', ')}]}`, count: written.length };
}

export function performanceKeys({ takes, channel, low = 0, high = 1, glideMs = 100 }: PerformanceInput) {
  const [base, ...rest] = takes;
  if (base.from !== 0) throw new Error('The first take starts at zero');
  if (takes.reduce((n, take) => n + take.points.length, 0) > MAX_POINTS) throw new Error(`Use at most ${MAX_POINTS} points across all takes`);
  let keys = keysOf(base, channel, glideMs);
  for (const take of rest) {
    if (take.to > base.to) throw new Error('A retake must fit the first take');
    const replacement = keysOf(take, channel, glideMs);
    const tail = take.to === base.to ? replacement : [...before(replacement, take.to), ...after(keys, take.to)];
    keys = [...before(keys, take.from), ...tail];
  }
  const stops = mappedKeys(keys, { channel, low, high });
  delete stops[0].ease;
  return recordingSource(stops);
}

// A jump at either cut needs two values at the same instant. The engine approaches the first and
// plays the last at the cut. Its very first key is special: it also plays at its own time.
export function applyTake(src: string, take: Take, mapping: Mapping, fps: number) {
  const current = valueOf(src, fps);
  const old: Stop[] | null = current.kind === 'number' ? [{ at: 0, value: current.n }] : current.kind === 'keys' && current.numeric ? current.stops : null;
  if (!old) throw new Error('Choose a numeric literal or numeric keyframes');
  const from = take.from / 1000;
  const to = take.to / 1000;
  const run = keysOf(take, mapping.channel, mapping.glideMs ?? 100);
  const replacement = mappedKeys(before(run, take.to), mapping);
  for (const [i, k] of old.entries()) {
    if (!Number.isFinite(k.at) || !Number.isFinite(k.value) || (i && k.at < old[i - 1].at)) throw new Error('Choose finite numeric keyframes in time order');
    if (k.ease === 'smooth' || k.ease === 'bezier' || (typeof k.ease === 'string' && k.ease.includes('spring')))
      throw new Error('Cannot preserve a spring or an ease that depends on neighbouring keys');
  }
  if (old[0].at === old[1]?.at && old[0].at >= to) throw new Error('The first two keys have the same time');
  const left = old.filter((k) => k.at < from);
  const right = old.filter((k) => k.at >= to);
  const at = (t: number) => {
    const i = old.findIndex((k) => k.at >= t);
    if (i < 0) return old[old.length - 1].value;
    const a = old[i - 1];
    const b = old[i];
    if (!a || b.at === t) return b.value;
    if (b.ease === 'hold') return a.value;
    if (b.ease !== undefined && b.ease !== 'linear') throw new Error(`Cannot cut a non-linear ease at ${t}s`);
    return Number(a.value) + ((t - a.at) / (b.at - a.at)) * (Number(b.value) - Number(a.value));
  };
  if (from > 0 && !left.length) left.push({ at: 0, value: old[0].value });
  if (left.length) {
    const next = old.find((k) => k.at >= from);
    if (next && next.ease !== 'hold') left.push({ at: from, value: at(from), ease: next.ease });
  } else delete replacement[0].ease;
  // Keep every old key at to, including its ease. A step in front isolates the recorded motion.
  const end = replacement.at(-1)!;
  const first = right[0];
  if (end.at === to && first?.at === to && end.value === first.value && (first.ease === undefined || first.ease === 'linear')) replacement.pop();
  else if (first?.at !== to || first.ease !== 'hold') right.unshift({ at: to, value: at(to), ease: 'hold' });
  return recordingSource([...left, ...replacement, ...right], current.kind === 'keys' ? current.frames : undefined).value;
}
