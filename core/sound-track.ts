// The composition's sound track (meta.sounds) as compiling makes it: each audio element's sound, and each video
// element's own sound (原声, docs/decisions/document-model.md#own-sound), with a keyframed volume sampled into its
// level curve. The preview (runtime/sound.ts), and the render (ops/sound-mix.ts)
// mix this one list; the web export mixes the engine's own (web/src/engine-draw.ts). Split from core.ts.
import type { CompiledLayer, CompiledSegment, Sound, Tokens, Value } from './types.ts';
import { gainAt } from './types.ts';

/** Mix the audible stretch of an instance onto its parent's clock. It is one composition element in the
 * parent's timeline, so the sounds it contributes carry no directly editable element id there. */
export function instanceSounds(layer: CompiledLayer, source: Sound[], length: number): Sound[] {
  const p = layer.props;
  if (!source.length || !(length > 0) || (p.rate !== undefined && Number(p.rate) !== 1) || layer.anim.some((s) => ['rate', 'start', 'in'].includes(s.prop)))
    return [];
  const begin = layer.start + Math.max(0, Number(p.start) || 0);
  const offset = Math.max(0, Number(p.in) || 0);
  const sounds: Sound[] = [];
  for (let zero = begin - (p.loop ? offset % length : offset); zero < layer.end; zero += length) {
    for (const s of source) {
      const at = s.at ?? 0;
      const span = s.dur ?? length - at;
      const from = Math.max(begin, zero + at);
      const to = Math.min(layer.end, zero + length, zero + at + span);
      if (to <= from) continue;
      const skip = from - (zero + at),
        dur = to === zero + at + span && skip === 0 ? span : to - from;
      const out: Sound = { ...s, id: undefined, at: from, dur, in: (s.in ?? 0) + skip };
      if ((skip > 0.000001 || dur < span - 0.000001) && (s.gain || s.fadeIn || s.fadeOut)) {
        const value = (t: number) => gainAt(s, t) * Math.min(1, s.fadeIn ? t / s.fadeIn : 1) * Math.min(1, s.fadeOut ? (span - t) / s.fadeOut : 1);
        const points = [skip, ...(s.gain ?? []).map(([t]) => t), s.fadeIn ?? 0, span - (s.fadeOut ?? 0), skip + dur];
        out.gain = [...new Set(points.filter((t) => t >= skip && t <= skip + dur))].sort((a, b) => a - b).map((t) => [t - skip, value(t)]);
        delete out.fadeIn;
        delete out.fadeOut;
      }
      sounds.push(out);
    }
    if (!p.loop) break;
  }
  return sounds;
}

/** A prop's value along its keyframes (core.ts keyedAt), handed in so this module does not import core.ts. */
export type KeyedAt = (segs: CompiledSegment[], base: Value, lt: number, tokens: Tokens, theme: string) => Value;

/** An audio element's sound: from `at` (seconds) for `dur`, its props in, volume, fadeIn and fadeOut, a keyframed
 * volume as its curve. None without a file. */
export function audioSound(
  id: string,
  p: Record<string, unknown>,
  anim: CompiledSegment[],
  at: number,
  dur: number,
  tokens: Tokens,
  theme: string,
  keyedAt: KeyedAt,
): Sound | null {
  const sound: Sound = { src: String(p.src ?? ''), id, at, dur };
  if (!sound.src) return null;
  for (const k of ['in', 'volume', 'fadeIn', 'fadeOut'] as const) if (typeof p[k] === 'number') sound[k] = p[k];
  // a keyframed volume: its curve, sampled, in place of the one level
  const keyed = anim.filter((g) => g.prop === 'volume');
  if (keyed.length && Number.isFinite(dur)) {
    sound.gain = volumeEnvelope(keyed, (p.volume ?? 1) as Value, dur, tokens, theme, keyedAt);
    delete sound.volume;
  }
  return sound;
}

/** A video element's own sound (as an editor's clip has), shown from `at` for `len` seconds: from where its footage
 * plays (props.start into the element, `in` seconds into the file) for as long as it shows, at its volume or keyframed
 * volume. None when it is muted, at volume 0, or plays at another speed (rate, or `in` keyframed to fast-forward),
 * which sound at its own speed would leave behind the picture. */
export function videoSound(cl: CompiledLayer, at: number, len: number, tokens: Tokens, theme: string, keyedAt: KeyedAt): Sound | null {
  const p = cl.props;
  const src = String(p.src ?? '');
  if (!src || p.muted === true) return null;
  if ((p.rate !== undefined && Number(p.rate) !== 1) || cl.anim.some((g) => g.prop === 'in' || g.prop === 'rate' || g.prop === 'start')) return null;
  const begin = Math.max(0, Number(p.start) || 0);
  const dur = Math.max(0, len - begin);
  if (!(dur > 0)) return null;
  const sound: Sound = { src, id: cl.id, video: true, at: at + begin, in: Math.max(0, Number(p.in) || 0), dur };
  for (const k of ['volume', 'fadeIn', 'fadeOut'] as const) if (typeof p[k] === 'number') sound[k] = p[k];
  const keyed = cl.anim.filter((g) => g.prop === 'volume');
  if (keyed.length) {
    sound.gain = volumeEnvelope(keyed, (p.volume ?? 1) as Value, dur, tokens, theme, keyedAt, begin);
    delete sound.volume;
    if (sound.gain.every(([, v]) => v === 0)) return null;
  } else if (sound.volume === 0) return null;
  return sound;
}

/** Points of a sound's keyframed volume (seconds from its start, level), SOUND_RATE a second and
 * only where it bends, so a mixer joins them with straight lines and hears the curve. `from`: the element's seconds
 * where the sound starts (a video's props.start), since its keyframes count from the element's start. */
const SOUND_RATE = 60;
export function volumeEnvelope(
  segs: CompiledSegment[],
  base: Value,
  dur: number,
  tokens: Tokens,
  theme: string,
  keyedAt: KeyedAt,
  from = 0,
): [number, number][] {
  const n = Math.max(1, Math.ceil(dur * SOUND_RATE));
  const at = (k: number) => Math.min(dur, k / SOUND_RATE);
  const vs = Array.from({ length: n + 1 }, (_, k) => Math.max(0, Number(keyedAt(segs, base, from + at(k), tokens, theme)) || 0));
  const out: [number, number][] = [];
  for (let k = 0; k <= n; k++) {
    // a point between two it lies on the line of adds nothing
    if (k > 0 && k < n && Math.abs(vs[k]! - (vs[k - 1]! + vs[k + 1]!) / 2) < 1e-4) continue;
    out.push([+at(k).toFixed(4), +vs[k]!.toFixed(4)]);
  }
  return out;
}

/** A sound of a TSX composition as the engine places it on the film's clock (engine/format/src/sounds.rs `Sound`): `dur`
 * runs to where its group or the composition ends. */
/** A sound as placed: `clock` is the film second at 0 on the clock its volume keys are written on, when not 0. */
export type PlacedSound = Sound & { id: string; at: number; dur: number; clock?: number };

/** The sounds, each for as long as it is heard: until its group or the composition ends, or its file does, whichever
 * is first, so a fade out ends where it stops; a sound along a time map ends where the map reaches its file's end.
 * `length` answers a sound's file's seconds (0 for a video's own sound when its file has none). */
export async function heardFor(sounds: PlacedSound[], length: (s: PlacedSound) => Promise<number>): Promise<PlacedSound[]> {
  const out: PlacedSound[] = [];
  for (const s of sounds) {
    const len = await length(s);
    const dur = Math.min(s.dur, s.map ? reaches(s.map, len) : len - (s.in ?? 0));
    if (dur > 0) out.push({ ...s, dur });
  }
  return out;
}

/** The first second along a time map ([seconds, file second] points joined by straight lines) at which it reaches the
 * file's second `end`: infinite when it never does. */
export function reaches(map: [number, number][], end: number): number {
  if (!map.length) return Infinity;
  if (map[0]![1] >= end) return map[0]![0];
  for (let k = 1; k < map.length; k++) {
    const [a, sa] = map[k - 1]!,
      [b, sb] = map[k]!;
    if (sb >= end) return a + ((b - a) * (end - sa)) / (sb - sa);
  }
  return Infinity;
}

/** What a composition does to its sounds' mix as a whole (engine/format sounds.rs `Master`,
 * docs/decisions/media.md#loudness): `gain` dB, then a limiter holding the true peak under `truePeak` dBTP; `loudness`
 * is the LUFS normalize_loudness brought it to, kept to tell when the mix has moved since. */
export type SoundMaster = { loudness?: number; gain?: number; truePeak?: number };
/** A mix's loudness (engine/src/loudness.rs `Measure`): LUFS, LU and dBTP; null where a silent mix has none. */
export type Loudness = {
  integrated: number | null;
  range: number;
  truePeak: number | null;
  maxMomentary: number | null;
  maxShortTerm: number | null;
  silent: boolean;
};

/** Sound encoded at this many kbps or fewer peaks higher once decoded: its ceiling is a dB lower (Spotify keeps 1 dB
 * of headroom for lossy encodings). */
export const LOW_KBPS = 128;
/** The ceiling a master's `truePeak` comes to in sound encoded at `kbps`. */
export function ceilingAt(truePeak: number, kbps: number): number {
  return kbps <= LOW_KBPS ? truePeak - 1 : truePeak;
}

/** What a mix came to: its loudness after its master, and the deepest its limiter went (dB, 0 when it never acted). */
export type Mixed = { loudness: Loudness; limited: number };
/** A render's sound as its answer tells it: the mix's loudness, with a warning when its true peak passes 0 dBTP. */
export type SoundReport = Mixed & { warning?: string };

/** The report of a mix written, its numbers to a tenth. */
export function soundReport(m: Mixed | undefined): SoundReport | undefined {
  if (!m) return undefined;
  const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
  const l = m.loudness;
  const loudness: Loudness = {
    ...l,
    integrated: r1(l.integrated),
    range: r1(l.range) ?? 0,
    truePeak: r1(l.truePeak),
    maxMomentary: r1(l.maxMomentary),
    maxShortTerm: r1(l.maxShortTerm),
  };
  const out: SoundReport = { loudness, limited: Math.round(m.limited * 10) / 10 };
  if ((l.truePeak ?? -Infinity) > 0)
    out.warning = `the sound's true peak is ${l.truePeak!.toFixed(1)} dBTP, over 0: it clips once decoded. Bring it down with normalize_loudness (a truePeak ceiling), or lower the loudest sounds' volume.`;
  return out;
}
