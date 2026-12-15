// FR6.3. An input only chooses normalized samples. It cannot write attributes or open a device.
import { isClock, windowOf } from './tsx-time.ts';
import type { TsxTree } from './tsx-tree.ts';
import { valueOf } from './tsx-values.ts';
import type { Sample } from './tool-recording.ts';

export type Manual = 'mouse' | 'trackpad' | 'wasd';
export type Midi = { type: 'midi'; cc: number; channel: number };
type Music = { type: 'audio'; element: string; gain: number; file: string; start: number; end: number; offset: number; volume: number };
type Beat = { type: 'beat'; bpm: number; offset: number; decay: number };
export type Input = Manual | Music | Beat | Midi;
export type Sources = { x?: Input; y?: Input };
export type MidiEvent = { ms: number; cc: number; channel: number; value: number };
export const axes = ['x', 'y'] as const;
const dict = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const only = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every((k) => keys.includes(k));
const between = (v: unknown, a: number, b: number): v is number => typeof v === 'number' && v >= a && v <= b;
const int = (v: unknown, a: number, b: number): v is number => between(v, a, b) && Number.isInteger(v);

function input(raw: unknown, tree: TsxTree): Input | null {
  if (raw === 'mouse' || raw === 'trackpad' || raw === 'wasd') return raw;
  if (!dict(raw)) return null;
  const { type } = raw;
  if (type === 'beat' && only(raw, ['type', 'bpm', 'offset', 'decay'])) {
    const { bpm, offset = 0, decay = 0.18 } = raw;
    return between(bpm, 1, 600) && between(offset, -86400, 86400) && between(decay, 0.01, 10) ? { type, bpm, offset, decay } : null;
  }
  if (type === 'midi' && only(raw, ['type', 'channel', 'cc'])) {
    const { channel = 1, cc } = raw;
    return int(channel, 1, 16) && int(cc, 0, 127) ? { type, cc, channel } : null;
  }
  if (type !== 'audio' || !only(raw, ['type', 'element', 'gain'])) return null;
  const { element, gain = 1 } = raw;
  if (typeof element !== 'string' || !element || !between(gain, 0.01, 100)) return null;
  const root = tree.root[0]!;
  const items = root.children.filter((c) => (isClock(c) ? c.children[0]! : c).id === element);
  if (items.length !== 1) return null;
  const item = items[0]!,
    el = isClock(item) ? item.children[0]! : item;
  if (el.tag !== 'Audio' || item.attrs.speed || item.attrs.time || el.attrs.loop || el.attrs.speed) return null;
  const span = windowOf(tree, [root.id, item.id]);
  const src = valueOf(el.attrs.src ?? ''),
    offset = valueOf(el.attrs.offset ?? '{0}'),
    volume = valueOf(el.attrs.volume ?? '{1}');
  if (
    'why' in span ||
    src.kind !== 'text' ||
    offset.kind !== 'number' ||
    !between(offset.n, 0, 86400) ||
    volume.kind !== 'number' ||
    !between(volume.n, 0, 100)
  )
    return null;
  const file = src.text.replace(/^\//, '');
  if (
    !/^media\/.+\.(wav|mp3|aac|m4a|ogg|flac|opus|aif|aiff)$/i.test(file) ||
    /[\\?#%\p{Cc}]/u.test(file) ||
    file.split('/').some((p) => !p || p === '.' || p === '..')
  )
    return null;
  return { type, element, gain, file, offset: offset.n, volume: volume.n, start: span.start, end: span.end };
}

export function sourcesOf(tree: TsxTree, source: unknown, slider: boolean): Sources | null {
  const split = dict(source) && 'x' in source;
  if (split && !only(source, slider ? ['x'] : ['x', 'y'])) return null;
  const x = input(split ? source.x : source, tree);
  if (!x) return null;
  const y = slider ? undefined : split ? (source.y === undefined ? undefined : input(source.y, tree)) : typeof x === 'string' ? x : undefined;
  if (y === null) return null;
  if (typeof x === 'object' && x.type === 'audio' && typeof y === 'object' && y.type === 'audio' && x.element !== y.element) return null;
  return y ? { x, y } : { x };
}

export const allows = (s: Sources | undefined, kind: Manual) => !s || s.x === kind || s.y === kind;
export const timed = (s?: Sources) =>
  !!s &&
  axes.some((a) => {
    const v = s[a];
    return typeof v === 'object' && v.type !== 'midi';
  });
export const hasMidi = (s?: Sources) =>
  !!s &&
  axes.some((a) => {
    const v = s[a];
    return typeof v === 'object' && v.type === 'midi';
  });
export function manualPoint(s: Sources | undefined, kind: Manual, prev: Sample, p: Sample): Sample {
  if (!s) return p;
  return { ms: p.ms, x: s.x === kind ? p.x : prev.x, y: s.y === kind ? p.y : prev.y };
}
export function midiPoint(s: Sources, prev: Sample, event: MidiEvent) {
  let p = prev;
  if (!int(event.value, 0, 127)) return p;
  for (const axis of axes) {
    const v = s[axis];
    if (typeof v === 'object' && v.type === 'midi' && v.channel === event.channel && v.cc === event.cc) p = { ...p, [axis]: event.value / 127 };
  }
  return p;
}

export function beatAt(beat: Beat, t: number) {
  if (t < beat.offset) return 0;
  const cycles = ((t - beat.offset) * beat.bpm) / 60;
  const age = (Math.max(0, cycles - Math.floor(cycles + 1e-9)) * 60) / beat.bpm;
  return Math.max(0, 1 - age / beat.decay);
}

export function musicOf(s: Sources) {
  for (const a of axes) {
    const v = s[a];
    if (typeof v === 'object' && v.type === 'audio') return v;
  }
}

export type AudioSamples = { pcm: Int16Array; rate: number; start: number };
function amplitude(s: Music, t: number, a?: AudioSamples) {
  if (!a || t < s.start || t >= s.end) return 0;
  const i = Math.max(0, Math.round((t - a.start) * a.rate));
  const n = Math.max(1, Math.round(a.rate * 0.02));
  let energy = 0;
  for (let j = i; j < i + n && j < a.pcm.length; j++) energy += (a.pcm[j]! / 32768) ** 2;
  return Math.min(1, s.gain * s.volume * Math.sqrt(energy / n));
}

// Generate once on the playback grid. A slow preview can skip a frame without losing a beat in the take.
export function sourcePoints(s: Sources, start: number, limit: number, fps: number, home: number, events: MidiEvent[], audio?: AudioSamples) {
  if (events.length && !hasMidi(s)) throw Error('The control has no MIDI input');
  if (
    events.some((e, i) => !int(e.ms, 0, limit) || (i > 0 && e.ms < events[i - 1]!.ms) || !int(e.cc, 0, 127) || !int(e.channel, 1, 16) || !int(e.value, 0, 127))
  )
    throw Error('Use ordered MIDI CC events within the recording window');
  const points: Sample[] = [];
  let p = { ms: 0, x: home, y: 0.5 },
    next = 0;
  function add(ms: number, t: number) {
    while (next < events.length && events[next]!.ms <= ms) p = midiPoint(s, p, events[next++]!);
    p = { ...p, ms };
    for (const axis of axes) {
      const v = s[axis];
      if (typeof v !== 'object') continue;
      if (v.type === 'beat') p[axis] = beatAt(v, t);
      if (v.type === 'audio') p[axis] = amplitude(v, t, audio);
    }
    points.push(p);
  }
  add(0, start);
  const rate = Math.min(fps, 60);
  const first = Math.floor(start * rate) + 1;
  for (let i = 0; i < Math.ceil((limit / 1000) * rate); i++) {
    const t = (first + i) / rate,
      ms = Math.round((t - start) * 1000);
    if (ms >= limit) break;
    if (ms > 0) add(ms, t);
  }
  add(limit, start + limit / 1000);
  return points;
}

export function clockPoint(s: Sources, p: Sample, from: Sample) {
  const out = { ...p, ms: from.ms };
  for (const axis of axes) {
    const v = s[axis];
    if (typeof v === 'object' && v.type !== 'midi') out[axis] = from[axis];
  }
  return out;
}

// Merge the sampled clock with live movement even when the stage skipped a picture.
export function clockTake(s: Sources, clock: Sample[], raw: Sample[]) {
  const last = raw.at(-1)!;
  let j = 1;
  const points: Sample[] = [];
  for (const p of clock) {
    if (p.ms >= last.ms) break;
    while (raw[j]!.ms < p.ms) j++;
    const a = raw[j - 1]!,
      b = raw[j]!,
      f = (p.ms - a.ms) / (b.ms - a.ms);
    points.push(clockPoint(s, { ms: p.ms, x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y) }, p));
  }
  points.push(last);
  return points;
}
