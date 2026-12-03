// A sequence (DP1): shots of footage laid end to end on one track of a composition, as an editor cuts them. The agent
// says which shots, in which order, for how long; this module places every one where the last ends (no gaps, no
// overlaps), pairs each clip with its own sound (a video element is silent), offsets that sound for J and L cuts,
// overlaps a dissolve, lays cutaways over the cut while the sound under them goes on, and ducks the music under the
// shots that speak. The document holds only ordinary elements: a group `<track>` with the shots and their sound, a
// group `<track>-over` with the cutaways, and audio elements `<track>-music…`. A later call reads the shots back from
// those elements, so trimming one ripples the rest without restating the list.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import type { Layer, Time } from '../core/types.ts';

/** A shot as the agent gives it. */
export type Shot = {
  id?: string;
  src: string;
  /** Seconds into the file where the shot starts. */
  in?: number;
  /** How long it is on screen: seconds, "12f" or "4b". Default: to its out, or the rest of the file (4 s for a still). */
  dur?: Time;
  /** Seconds into the file where it ends (instead of dur). */
  out?: number;
  rate?: number;
  /** Its own sound's volume (0 mutes it). Default 1 when the file has sound. */
  sound?: number;
  /** J-cut: its sound starts this many seconds before its picture. */
  lead?: number;
  /** L-cut: its sound runs on this many seconds under the next shot. */
  lag?: number;
  /** How it replaces the shot before it: cut (default) or dissolve (overlaps the last one by tdur). */
  transition?: 'cut' | 'dissolve';
  tdur?: number;
  fit?: 'cover' | 'contain';
};
/** A cutaway (B-roll) over the sequence: its picture shows, the sound under it goes on. */
export type Overlay = { id?: string; src: string; at: Time; dur: Time; in?: number; sound?: number; fit?: 'cover' | 'contain' };
export type Music = { src: string; in?: number; volume?: number; duck?: number; fadeIn?: number; fadeOut?: number };
export type SequenceInput = {
  track?: string;
  at?: number;
  shots?: Shot[];
  change?: (Partial<Shot> & { shot: string; remove?: boolean; roll?: number })[];
  insert?: (Shot & { after?: string })[];
  overlays?: Overlay[];
  music?: Music | null;
  snap?: boolean;
  bpm?: number;
};
/** A file's length and sound; composition names a nested composition (its sounds play inside it). */
export type Media = { duration?: number; audio: boolean; still: boolean; composition?: string };
export type Frame = { width: number; height: number; fps: number; bpm?: number };

const probed = new Map<string, { mtime: number; m: Media }>();
/** How long a file plays and whether it has sound (a picture is a still). */
export function probeMedia(file: string): Media {
  const st = fs.statSync(file, { throwIfNoEntry: false });
  if (!st) throw new Error(`no file at ${file}`);
  const hit = probed.get(file);
  if (hit && hit.mtime === st.mtimeMs) return hit.m;
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', file]);
  const j = r.status ? {} : (JSON.parse(r.stdout.toString()) as { streams?: { codec_type: string }[]; format?: { duration?: string } });
  const d = Number(j.format?.duration);
  const still = /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(file) || !(d > 0);
  const m: Media = { duration: still ? undefined : d, audio: !!j.streams?.some((s) => s.codec_type === 'audio'), still };
  probed.set(file, { mtime: st.mtimeMs, m });
  return m;
}

const STILL_DUR = 4;
/** Two frames of fade on every cut sound: an editor's guard against a click where a waveform is cut mid-swing. */
const EDGE_FADE_FRAMES = 2;
const DUCK_RAMP = 0.3;

export function secondsOf(v: Time, f: Frame): number {
  if (typeof v === 'number') return v;
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*(f|b|s)?\s*$/.exec(String(v));
  if (!m) throw new Error(`bad time ${JSON.stringify(v)}: use seconds (2.5), frames ("75f") or beats ("4b")`);
  const n = parseFloat(m[1]);
  if (m[2] === 'f') return n / f.fps;
  if (m[2] === 'b') {
    if (!f.bpm) throw new Error(`beat time ${JSON.stringify(v)} needs a bpm (meta.bpm or bpm)`);
    return (n * 60) / f.bpm;
  }
  return n;
}
const onFrame = (s: number, fps: number) => Math.round(s * fps) / fps;
const r3 = (n: number) => +n.toFixed(3);

/** The shots a track holds now, read back from its elements. */
/** What a shot or a cutaway shows, as sequence takes it: a media file, or a nested composition as composition:<name>. */
const srcOf = (l: Layer) => (l.type === 'composition' ? `composition:${String(l.props?.composition)}` : String(l.props?.src));

export function readShots(track: Layer | undefined): Shot[] {
  if (!track?.elements) return [];
  const kids = track.elements;
  const sound = new Map(kids.filter((l) => l.type === 'audio' && l.id.endsWith('-sound')).map((l) => [l.id.slice(0, -'-sound'.length), l]));
  return kids
    .filter((l) => l.type === 'video' || l.type === 'image' || (l.type === 'composition' && typeof l.props?.composition === 'string'))
    .sort((a, b) => Number(a.start ?? 0) - Number(b.start ?? 0))
    .map((l) => {
      const p = l.props ?? {};
      const s = Number(l.start ?? 0);
      const e = Number(l.end);
      const a = sound.get(l.id);
      const fade = (l.anim ?? []).find((x) => x.prop === 'opacity');
      return {
        id: l.id,
        src: srcOf(l),
        ...(p.in !== undefined ? { in: Number(p.in) } : {}),
        dur: r3(e - s),
        ...(p.rate !== undefined && p.rate !== 1 ? { rate: Number(p.rate) } : {}),
        ...(p.fit === 'contain' ? { fit: 'contain' as const } : {}),
        ...(a
          ? {
              sound: Number(a.props?.volume ?? 1),
              ...(Number(a.start ?? 0) < s ? { lead: r3(s - Number(a.start)) } : {}),
              ...(Number(a.end) > e ? { lag: r3(Number(a.end) - e) } : {}),
            }
          : { sound: 0 }),
        ...(fade ? { transition: 'dissolve' as const, tdur: Number(fade.dur ?? 0.5) } : {}),
      };
    });
}

/** Apply change and insert to the shots there are: ripple edits by id. */
export function editShots(shots: Shot[], i: Pick<SequenceInput, 'change' | 'insert'>): Shot[] {
  let out = shots.map((s) => ({ ...s }));
  for (const c of i.change ?? []) {
    const k = out.findIndex((s) => s.id === c.shot);
    if (k < 0) throw new Error(`no shot "${c.shot}" in the sequence (it has ${out.map((s) => s.id).join(', ') || 'none'})`);
    if (c.remove) {
      out.splice(k, 1);
      continue;
    }
    if (c.roll) {
      // a roll edit moves the cut after this shot: it gets longer by roll, the next starts that much later in its
      // file and is shorter by as much, so nothing after them moves
      const a = out[k],
        b = out[k + 1];
      if (!b) throw new Error(`roll moves the cut after ${c.shot}, and it is the last shot`);
      if (typeof a.dur !== 'number' || typeof b.dur !== 'number') throw new Error('roll needs both shots timed in seconds (dur)');
      if (b.dur - c.roll <= 0 || a.dur + c.roll <= 0) throw new Error(`a roll of ${c.roll} s leaves a shot with no length`);
      out[k] = { ...a, dur: +(a.dur + c.roll).toFixed(3) };
      out[k + 1] = { ...b, in: +((b.in ?? 0) + c.roll * (b.rate ?? 1)).toFixed(3), dur: +(b.dur - c.roll).toFixed(3) };
      continue;
    }
    const { shot: _, remove: __, roll: ___, ...rest } = c;
    // a new out or dur replaces the other
    const next = { ...out[k], ...rest };
    if (rest.out !== undefined && rest.dur === undefined) delete next.dur;
    if (rest.dur !== undefined && rest.out === undefined) delete next.out;
    out[k] = next;
  }
  for (const n of i.insert ?? []) {
    const { after, ...shot } = n;
    const k = after === undefined ? out.length : after === '' ? 0 : out.findIndex((s) => s.id === after) + 1;
    if (k === 0 && after) throw new Error(`no shot "${after}" to insert after`);
    out.splice(k, 0, shot);
  }
  return out;
}

export type Laid = {
  /** The group holding the shots, their sound and (a group in it) the cutaways. */
  track: Layer;
  music: Layer[];
  /** What the agent reads back: one line per shot, its window on the sequence and in the file. */
  edl: string[];
  length: number;
  warnings: string[];
};

/**
 * Lay the shots out. file resolves a src to a file on disk (for its length and whether it has sound); ref is what the
 * element stores. ids names taken elsewhere in the composition (a shot gets a fresh one).
 */
export function layout(shots: Shot[], i: SequenceInput, f: Frame, media: (src: string) => { media: Media; ref: string }, taken: Set<string>): Laid {
  const name = i.track ?? 'cut';
  const at = i.at ?? 0;
  const W = f.width,
    H = f.height,
    fps = f.fps;
  const beat = f.bpm ? 60 / f.bpm : undefined;
  if (i.snap && !beat) throw new Error('snap needs a bpm: give bpm, or set meta.bpm');
  const warnings: string[] = [];
  const used = new Set(taken);
  const idFor = (want: string | undefined, src: string) => {
    if (want && !used.has(want)) return (used.add(want), want);
    const base =
      (
        want ||
        src
          .split(/[/:]/)
          .pop()!
          .replace(/\.[^.]*$/, '')
      )
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'shot';
    let id = base;
    for (let k = 2; used.has(id); k++) id = `${base}-${k}`;
    used.add(id);
    return id;
  };
  const kids: Layer[] = [];
  const sounds: Layer[] = [];
  const edl: string[] = [];
  /** Where each shot's own sound plays loud enough to duck the music under: [from, to) on the sequence. */
  const speaking: [number, number][] = [];
  let t = 0;
  shots.forEach((s, k) => {
    const { media: m, ref } = media(s.src);
    const id = idFor(s.id, s.src);
    const rate = s.rate ?? 1;
    const inn = s.in ?? 0;
    let dur =
      s.dur !== undefined ? secondsOf(s.dur, f) : s.out !== undefined ? (s.out - inn) / rate : m.still ? STILL_DUR : ((m.duration ?? STILL_DUR) - inn) / rate;
    if (i.snap && beat) dur = Math.max(1, Math.round(dur / beat)) * beat;
    dur = onFrame(dur, fps);
    if (!(dur > 0)) throw new Error(`shot ${id} has no length (in ${inn}, out ${s.out ?? '-'}, dur ${s.dur ?? '-'})`);
    if (!m.still && m.duration !== undefined && inn + dur * rate > m.duration + 1 / fps) {
      warnings.push(
        `${id}: ${s.src} is ${r3(m.duration)} s long; from ${inn} s it runs out ${r3(inn + dur * rate - m.duration)} s before the shot ends (the last frame holds)`,
      );
    }
    const dissolve = k > 0 && s.transition === 'dissolve' ? onFrame(Math.min(s.tdur ?? 0.5, dur / 2), fps) : 0;
    const start = onFrame(Math.max(0, t - dissolve), fps);
    const end = onFrame(start + dur, fps);
    kids.push({
      id,
      type: m.composition ? 'composition' : m.still ? 'image' : 'video',
      start,
      end,
      props: {
        ...(m.composition ? { composition: m.composition } : { src: ref }),
        ...(m.still ? {} : { in: inn, ...(rate !== 1 ? { rate } : {}) }),
        x: W / 2,
        y: H / 2,
        w: W,
        h: H,
        fit: s.fit ?? 'cover',
      },
      bleed: true,
      ...(dissolve ? { anim: [{ prop: 'opacity', from: 0, to: 1, dur: dissolve, ease: 'inOutSine' }] } : {}),
    });
    const vol = s.sound ?? (m.audio ? 1 : 0);
    // a J-cut cannot reach before the sequence starts or before the file does
    const lead = r3(Math.min(s.lead ?? 0, start, inn / rate));
    if (vol > 0 && m.audio && !m.still) {
      const lag = s.lag ?? 0;
      const a0 = onFrame(start - lead, fps);
      const a1 = onFrame(end + lag, fps);
      const edge = EDGE_FADE_FRAMES / fps;
      sounds.push({
        id: `${id}-sound`,
        type: 'audio',
        start: a0,
        end: a1,
        props: {
          src: ref,
          in: r3(inn - lead * rate),
          volume: vol,
          fadeIn: r3(lead ? Math.max(edge, Math.min(lead, 0.25)) : edge),
          fadeOut: r3(lag ? Math.max(edge, Math.min(lag, 0.25)) : edge),
        },
      });
      if (vol >= 0.5) speaking.push([a0, a1]);
    }
    const cutType = dissolve ? `dissolve ${dissolve}s` : 'cut';
    edl.push(
      `${String(k + 1).padStart(2)} ${id}  ${r3(start)}–${r3(end)} s on the sequence (${r3(end - start)} s)  ${s.src}${m.still ? ' (still)' : ` ${r3(inn)}–${r3(inn + (end - start) * rate)} s of the file`}` +
        `${vol > 0 && m.audio ? `  sound ${vol}${lead ? ` lead ${lead}s (J)` : s.lead ? ` (no J-cut: the file starts at ${inn} s)` : ''}${s.lag ? ` lag ${s.lag}s (L)` : ''}` : m.audio ? '  muted' : ''}${k ? `  in by ${cutType}` : ''}`,
    );
    t = end;
  });
  const length = r3(onFrame(t, fps));
  // the L-cut of the last shot and the J-cut of the first stay inside the sequence
  for (const a of sounds) {
    a.start = Math.max(0, Number(a.start));
    a.end = Math.min(length, Number(a.end));
  }
  const track: Layer = { id: name, type: 'composition', start: at, end: onFrame(at + length, fps), elements: [...kids, ...sounds] };

  let over: Layer | undefined;
  if (i.overlays?.length) {
    const items: Layer[] = i.overlays.map((o) => {
      const { media: m, ref } = media(o.src);
      const id = idFor(o.id, o.src);
      const s = onFrame(secondsOf(o.at, f), fps);
      const e = onFrame(Math.min(length, s + secondsOf(o.dur, f)), fps);
      if (e <= s) throw new Error(`cutaway ${id} starts at ${s} s, past the end of the sequence (${length} s)`);
      edl.push(`   over ${id}  ${r3(s)}–${r3(e)} s  ${o.src}${m.still ? ' (still)' : ` from ${o.in ?? 0} s`} (the sound under it goes on)`);
      return {
        id,
        type: m.composition ? 'composition' : m.still ? 'image' : 'video',
        start: s,
        end: e,
        props: {
          ...(m.composition ? { composition: m.composition } : { src: ref }),
          ...(m.still ? {} : { in: o.in ?? 0 }),
          x: W / 2,
          y: H / 2,
          w: W,
          h: H,
          fit: o.fit ?? 'cover',
        },
        bleed: true,
      };
    });
    const extra: Layer[] = [];
    for (const o of i.overlays)
      if ((o.sound ?? 0) > 0 && !media(o.src).media.composition) {
        const it = items.find((x) => x.props?.src === media(o.src).ref && x.start === onFrame(secondsOf(o.at, f), fps))!;
        extra.push({ id: `${it.id}-sound`, type: 'audio', start: it.start, end: it.end, props: { src: it.props!.src, in: o.in ?? 0, volume: o.sound } });
      }
    over = { id: `${name}-over`, type: 'composition', start: 0, end: length, elements: [...items, ...extra] };
    track.elements!.push(over);
  }

  const music: Layer[] = [];
  if (i.music) {
    const mu = i.music;
    const { ref } = media(mu.src);
    const vol = mu.volume ?? 0.8;
    const duck = mu.duck;
    // merge the spans the music ducks under, then cut the bed into loud and ducked pieces with a short ramp between
    const spans = duck === undefined ? [] : merge(speaking.map(([a, b]) => [Math.max(0, a), Math.min(length, b)] as [number, number]));
    const pieces: { from: number; to: number; volume: number }[] = [];
    let cur = 0;
    for (const [a, b] of spans) {
      if (a > cur) pieces.push({ from: cur, to: a, volume: vol });
      pieces.push({ from: Math.max(a, cur), to: b, volume: duck! });
      cur = b;
    }
    if (cur < length) pieces.push({ from: cur, to: length, volume: vol });
    const fadeIn = mu.fadeIn ?? 0.5;
    const fadeOut = mu.fadeOut ?? 1.5;
    pieces.forEach((p, k) => {
      const first = k === 0;
      const last = k === pieces.length - 1;
      // each later piece starts a ramp early, so the two cross over it
      const s = first ? p.from : Math.max(0, p.from - DUCK_RAMP);
      music.push({
        id: k ? `${name}-music-${k + 1}` : `${name}-music`,
        type: 'audio',
        start: onFrame(at + s, fps),
        end: onFrame(at + p.to, fps),
        props: { src: ref, in: r3((mu.in ?? 0) + s), volume: p.volume, fadeIn: first ? fadeIn : DUCK_RAMP, fadeOut: last ? fadeOut : DUCK_RAMP },
      });
    });
    edl.push(
      `   music ${mu.src} at ${vol}${spans.length ? `, ducked to ${duck} under ${spans.map(([a, b]) => `${r3(a)}–${r3(b)}`).join(', ')}` : ''}, fades ${fadeIn}s in / ${fadeOut}s out`,
    );
  }
  return { track, music, edl, length, warnings };
}

function merge(spans: [number, number][]): [number, number][] {
  const s = [...spans].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const x of s) {
    const last = out.at(-1);
    if (last && x[0] <= last[1] + DUCK_RAMP) last[1] = Math.max(last[1], x[1]);
    else out.push([...x]);
  }
  return out;
}

/** The music a sequence has now, read back from its pieces (the loudest piece's volume; the quietest is the duck). */
export function readMusic(pieces: Layer[]): Music | undefined {
  if (!pieces.length) return undefined;
  const sorted = [...pieces].sort((a, b) => Number(a.start ?? 0) - Number(b.start ?? 0));
  const vols = sorted.map((p) => Number(p.props?.volume ?? 1));
  const loud = Math.max(...vols);
  const quiet = Math.min(...vols);
  const p0 = sorted[0].props ?? {};
  return {
    src: String(p0.src),
    ...(p0.in ? { in: Number(p0.in) } : {}),
    volume: loud,
    ...(quiet < loud ? { duck: quiet } : {}),
    fadeIn: Number(p0.fadeIn ?? 0.5),
    fadeOut: Number(sorted.at(-1)!.props?.fadeOut ?? 1.5),
  };
}
/** The cutaways a sequence has now. */
export function readOverlays(over: Layer | undefined): Overlay[] {
  const kids = over?.elements ?? [];
  const sound = new Map(kids.filter((l) => l.type === 'audio').map((l) => [l.id.replace(/-sound$/, ''), Number(l.props?.volume ?? 1)]));
  return kids
    .filter((l) => l.type !== 'audio')
    .map((l) => ({
      id: l.id,
      src: srcOf(l),
      at: Number(l.start ?? 0),
      dur: r3(Number(l.end) - Number(l.start ?? 0)),
      ...(l.props?.in !== undefined ? { in: Number(l.props.in) } : {}),
      ...(sound.has(l.id) ? { sound: sound.get(l.id) } : {}),
    }));
}
