// duck_music (docs/decisions/media.md#ducking): music made quieter while someone speaks, written into the music's own
// volume as keys, so the preview, the timeline and every render hear and show the same dip and a person can move any
// key of it. Where the voice speaks comes from its transcript (transcripts/<media id>.json, the segments the
// transcribe operation wrote) or, without one, from its level (core/quiet.ts); core/duck.ts makes the gain and lays
// it over the volume. The volume as it was before is kept in `duckedFrom`, so ducking again (another `by`, another
// voice) starts from it rather than dipping a dip, and `off` puts it back. Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import { duckGain, duckedVolume, loudSpans, type Span } from '../../core/duck.ts';
import { levelAt, quietLevel } from '../../core/quiet.ts';
import type { PlacedSound } from '../../core/sound-track.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { refused } from '../../core/error-code.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { fpsOf } from '../../core/tsx-tree.ts';
import { sourceOf, valueOf, type Stop } from '../../core/tsx-values.ts';
import { parseTranscript, transcriptPath } from '../../core/transcript.ts';
import type { Context } from '../context.ts';
import { trackOf } from '../loudness.ts';
import { idOf, srcFile } from '../media-ids.ts';
import type { Operation } from '../operation.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { ok } from './tsx-elements.ts';
import { tsxOf } from './tsx-read.ts';
import { checked } from './tsx-run.ts';
import { levelsFrom } from '../peaks.ts';
import { ensurePeaks } from '../waveform.ts';

/** The voice's level is taken over windows of this many seconds from its kept peaks (ops/waveform.ts), as find_silence reads it. */
const WINDOW = 0.02;
/** What duck_music does when not told (the defaults of Premiere's and Resolve's ducking). */
const BY = -12;
const ATTACK = 0.15;
const RELEASE = 0.4;
const HOLD = 0.3;

type Input = {
  composition: string;
  voice?: string[];
  music?: string[];
  by?: number;
  attack?: number;
  release?: number;
  hold?: number;
  source?: 'transcript' | 'level';
  off?: boolean;
};

/** Where one placed voice speaks, in film seconds, and what said so. */
function spoken(
  ctx: Context,
  s: PlacedSound,
  source: Input['source'],
): { spans: Span[]; from: 'transcript' | 'level' } | Promise<{ spans: Span[]; from: 'level' }> {
  if (s.map) throw new Error(`${s.id} plays at another speed: duck under it from its level is not worked out along a time map yet`);
  const dir = ctx.project.dir;
  const file = srcFile(dir, s.src);
  const skip = s.in ?? 0;
  const film = (t: number) => s.at + t - skip;
  const clip = (spans: Span[]) =>
    spans
      .map((x) => ({ from: Math.max(x.from, skip), to: Math.min(x.to, skip + s.dur) }))
      .filter((x) => x.to > x.from)
      .map((x) => ({ from: film(x.from), to: film(x.to) }));
  const id = source === 'level' ? undefined : idOf(dir, file);
  const said = id && path.join(dir, transcriptPath(id));
  if (said && fs.existsSync(said))
    return { spans: clip(parseTranscript(JSON.parse(fs.readFileSync(said, 'utf8'))).segments.map((g) => ({ from: g.start, to: g.end }))), from: 'transcript' };
  if (source === 'transcript') throw new Error(`${s.id} has no transcript (transcribe it first, or duck from its level: source "level")`);
  return ensurePeaks(dir, file, 'asked').then((peaks) => {
    const levels = peaks ? levelsFrom(peaks, skip, s.dur, WINDOW) : new Float32Array(0);
    const level = quietLevel(levelAt(levels, 0.1), levelAt(levels, 0.9));
    return { spans: loudSpans(levels, WINDOW, level).map((x) => ({ from: s.at + x.from, to: s.at + x.to })), from: 'level' as const };
  });
}

/** The film second at 0 on the clock a placed sound's volume keys are written on (its own). */
const clockZero = (s: PlacedSound) => s.clock ?? 0;

export const DUCK_OPERATIONS: Operation[] = [
  {
    name: 'duck_music',
    fr: 'FR4',
    description:
      "Make music quieter while someone speaks: each music sound's volume is lowered by dB from attack seconds before the voice starts, held hold seconds after it stops, and brought back up over release seconds; pauses shorter than a full fall and rise stay down. Written as keys into the music's own volume (each key its volume times the dip, so a fade or swell it had stays under it), so the preview plays it at once, the timeline shows it and every render writes it. Where the voice speaks: its transcript's segments (transcripts/<media id>.json), or, with none or with source \"level\", where its level stands above its noise floor. voice: the speaking sounds (<Audio>, or a <Video>'s own sound), by id. music: the sounds to duck (default: every other <Audio>). The volume from before is kept in duckedFrom, so ducking again starts from it and off puts it back. Defaults: by −12 dB, attack 0.15 s, release 0.4 s, hold 0.3 s.",
    mutates: true,
    idempotent: true,
    positional: ['composition'],
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: { type: 'string', description: 'The TSX composition, by name' },
        voice: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'The sounds that speak, by element id' },
        music: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description: 'The sounds to duck, by element id (default: every <Audio> not in voice)',
        },
        by: { type: 'number', minimum: -40, maximum: 0, description: 'dB the music goes down (default −12)' },
        attack: { type: 'number', minimum: 0, maximum: 5, description: 'Seconds it takes to go down, ending where speech starts (default 0.15)' },
        release: { type: 'number', minimum: 0, maximum: 10, description: 'Seconds it takes to come back up (default 0.4)' },
        hold: { type: 'number', minimum: 0, maximum: 10, description: 'Seconds it stays down after speech stops (default 0.3)' },
        source: {
          type: 'string',
          enum: ['transcript', 'level'],
          description: 'Where the voice speaks: its transcript (refused without one) or its level; default the transcript when there is one',
        },
        off: { type: 'boolean', description: 'Put the music back as it was before it was ducked' },
      },
    },
    async prepare(ctx, input) {
      const i = input as Input;
      if (i.off) return null;
      if (!i.voice?.length) throw new Error('duck_music needs voice: the sounds that speak, by id');
      const rel = tsxOf(ctx, i);
      if (!rel) throw new Error(`${i.composition} is not a TSX composition: duck_music writes the volume of its sounds`);
      const t = await trackOf(ctx.project.dir, rel);
      const spans: Span[] = [];
      const from = new Set<string>();
      for (const v of i.voice) {
        const placed = t.sounds.filter((s) => s.id === v);
        if (!placed.length) throw new Error(`${v} plays no sound in ${i.composition}`);
        for (const s of placed) {
          const r = await spoken(ctx, s, i.source);
          spans.push(...r.spans);
          from.add(r.from);
        }
      }
      return { spans, from: [...from], sounds: t.sounds };
    },
    run(ctx, input, prepared: { spans: Span[]; from: string[]; sounds: PlacedSound[] } | null) {
      const i = input as Input;
      const rel = tsxOf(ctx, i)!;
      return checked(ctx, rel, () => {
        let tree = readTsx(ctx.project.dir, rel).tree;
        const voice = new Set(i.voice ?? []);
        const names = i.music ?? [...new Set((prepared?.sounds ?? []).filter((s) => !s.video && s.id && !voice.has(s.id)).map((s) => s.id))];
        if (i.off) {
          const back: string[] = [];
          for (const name of i.music ?? ducked(tree)) {
            const f = findElement(tree, name);
            if ('why' in f) throw refused(f);
            const was = f.el.attrs.duckedFrom;
            if (was === undefined) continue;
            const at = f.path.join('/');
            tree = ok(editTree(tree, { edit: 'attr', element: at, attr: 'volume', value: was === '{1}' ? null : was }));
            tree = ok(editTree(tree, { edit: 'attr', element: at, attr: 'duckedFrom', value: null }));
            back.push(name.split('/').at(-1)!);
          }
          writeTsxTree(ctx.project.dir, rel, tree);
          return { composition: i.composition, off: true, music: back };
        }
        const p = prepared!;
        if (!names.length) throw new Error(`${i.composition} has no music to duck: name it with music`);
        const gain = duckGain(p.spans, { by: i.by ?? BY, attack: i.attack ?? ATTACK, release: i.release ?? RELEASE, hold: i.hold ?? HOLD });
        const done: { element: string; keys: number }[] = [];
        for (const name of names) {
          if (voice.has(name)) throw new Error(`${name} is both voice and music`);
          const placed = p.sounds.filter((s) => s.id === name);
          if (!placed.length) throw new Error(`${name} plays no sound in ${i.composition}`);
          if (placed.some((s) => s.map)) throw new Error(`${name} plays at another speed: its volume's clock is not the film's, so it is not ducked yet`);
          const f = findElement(tree, name);
          if ('why' in f) throw refused(f);
          const src = f.el.attrs.duckedFrom ?? f.el.attrs.volume ?? '{1}';
          const v = valueOf(src, fpsOf(tree));
          if (v.kind !== 'number' && !(v.kind === 'keys' && v.numeric && v.stops.every((k) => k.ease === undefined || k.ease === 'linear')))
            throw new Error(`${name}'s volume is ${src}: duck_music lays its dip over a still volume or straight keys`);
          const base: number | Stop[] = v.kind === 'number' ? v.n : v.stops;
          if (placed.length > 1)
            throw new Error(`${name} is placed ${placed.length} times (a component used more than once) and they share one volume: duck it where it is placed`);
          const [s] = placed as [PlacedSound];
          const zero = clockZero(s);
          const next = duckedVolume(base, gain, zero, s.at - zero, s.at + s.dur - zero);
          if (next === base) continue;
          const at = f.path.join('/');
          tree = ok(editTree(tree, { edit: 'attr', element: at, attr: 'duckedFrom', value: src }));
          tree = ok(
            editTree(tree, {
              edit: 'attr',
              element: at,
              attr: 'volume',
              value: sourceOf(
                typeof next === 'number'
                  ? { kind: 'number', n: next }
                  : { kind: 'keys', numeric: true, stops: next, frames: v.kind === 'keys' ? v.frames : undefined },
              ),
            }),
          );
          done.push({ element: name, keys: typeof next === 'number' ? 0 : next.length });
        }
        writeTsxTree(ctx.project.dir, rel, tree);
        return { composition: i.composition, by: i.by ?? BY, from: p.from, speech: p.spans.length, music: done };
      });
    },
  },
];

/** Every element that was ducked, by its path. */
function ducked(tree: ReturnType<typeof readTsx>['tree']): string[] {
  const out: string[] = [];
  const walk = (els: typeof tree.root, at: string[]) => {
    for (const e of els) {
      const p = [...at, e.id];
      if (e.attrs.duckedFrom !== undefined) out.push(p.join('/'));
      walk(e.children ?? [], p);
    }
  };
  walk(tree.root, []);
  return out;
}
