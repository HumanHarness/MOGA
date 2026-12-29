// A composition's loudness (docs/decisions/media.md#loudness): measure_loudness tells how loud its sound is as a render
// writes it, normalize_loudness measures it once and writes the one gain that brings it to a target, with the true-peak
// ceiling its limiter holds, on its <Composition> (`loudness`, `loudnessGain`, `truePeak`). The preview plays that
// gain at once and the export writes it, as DaVinci Resolve's Normalize Audio Levels and Premiere's Auto Match write a
// clip's gain once rather than measuring again at every change. Part of the operation registry (DP6).
import { editTree } from '../../core/tsx-edits.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import type { RpcResults } from '../../core/operation-rpc.ts';
import { LOUDNESS_PRESETS, type LoudnessPreset } from '../encode.ts';
import { measureComposition, measureSound, normalizeComposition, type Normalized } from '../loudness.ts';
import type { Loudness } from '../../core/sound-track.ts';
import type { SoundNormalized } from '../../core/loudness-rpc.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { refused } from '../../core/error-code.ts';
import { fpsOf } from '../../core/tsx-tree.ts';
import { sourceOf, valueOf } from '../../core/tsx-values.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { tsxOf } from './tsx-read.ts';

/** The most normalize_loudness raises a mix by default, dB: a quiet mix brought further up mostly raises its noise. */
export const MAX_GAIN = 20;
/** How far a mix may move from the loudness it was brought to before measure_loudness says to normalize again, LU. */
export const DRIFT = 1;

/** The loudest a volume goes (the format's range for `volume`). */
const MAX_VOLUME = 10;

type Target = { loudness: number; truePeak: number; maxGain: number };
/** What normalize_loudness measured before it takes the project's lock: the mix, or each sound named alone. */
type Prepared = { target: Target; normalized: Normalized } | { target: Target; sounds: { element: string; loudness: Loudness }[] };

const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);

/** Each named sound heard alone; refuses a name that plays no sound in the composition. */
async function soundsOf(dir: string, rel: string, composition: string, elements: readonly string[]): Promise<{ element: string; loudness: Loudness }[]> {
  const out = [];
  for (const element of elements) {
    const loudness = await measureSound(dir, rel, element);
    if (!loudness) throw new Error(`${element} plays no sound in ${composition}: name an <Audio>, or a <Video> whose file has sound`);
    out.push({ element, loudness });
  }
  return out;
}

/** The gain, dB, that brings a sound alone to the target: no limiter holds a sound's own peaks, so the gain stops where
 * its true peak meets the ceiling, and where its volume would pass the format's most. */
function soundGain(l: Loudness, target: Target, loudest: number): { gain: number; held?: string } {
  const want = target.loudness - l.integrated!;
  const room = target.truePeak - (l.truePeak ?? -Infinity);
  const most = 20 * Math.log10(MAX_VOLUME / loudest);
  const gain = Math.min(want, target.maxGain, room, most);
  if (gain >= want - 0.05) return { gain };
  const held =
    gain === room
      ? `its true peak reaches ${target.truePeak} dBTP`
      : gain === most
        ? `its volume reaches ${MAX_VOLUME}`
        : `raised only ${target.maxGain} dB (max_gain)`;
  return { gain, held };
}

function tsxComposition(ctx: Parameters<Operation['run']>[0], composition: string): string {
  const rel = tsxOf(ctx, { composition });
  if (!rel) throw new Error(`${composition} is not a TSX composition: loudness is measured and set on a TSX composition's <Composition>`);
  return rel;
}

export const LOUDNESS_OPERATIONS: Operation[] = [
  rpcOperation('measure_loudness', {
    idempotent: true,
    fr: 'FR4',
    description:
      "How loud a composition's sound is, as a render writes it (through its master: the gain and true-peak limiter normalize_loudness set): integrated loudness (LUFS, ITU-R BS.1770), loudness range (LU, EBU Tech 3342), true peak (dBTP), and the loudest momentary (400 ms) and short-term (3 s) loudness. `silent` when nothing is above −70 LUFS. When the composition was normalized, says how far it has moved from that target since (`drift`, LU) and whether to normalize again (over 1 LU). raw: measure without the master, as the sounds are mixed. elements: measure each named sound alone (an <Audio>, or a <Video>'s own sound, as it plays there), in place of the mix.",
    positional: ['composition'],
    run: async (ctx, i) => {
      const rel = tsxComposition(ctx, i.composition);
      if (i.elements) {
        const sounds = await soundsOf(ctx.project.dir, rel, i.composition, i.elements);
        return {
          composition: i.composition,
          sounds: sounds.map(({ element, loudness: l }) => ({
            element,
            integrated: r1(l.integrated),
            truePeak: r1(l.truePeak),
            range: r1(l.range),
            silent: l.silent,
          })),
        };
      }
      const m = await measureComposition(ctx.project.dir, rel, !!i.raw);
      const l = m.loudness;
      const out: Extract<RpcResults['measure_loudness'], { silent: boolean }> = {
        composition: i.composition,
        integrated: r1(l.integrated),
        range: r1(l.range),
        truePeak: r1(l.truePeak),
        maxMomentary: r1(l.maxMomentary),
        maxShortTerm: r1(l.maxShortTerm),
        silent: l.silent,
      };
      if (m.limited < 0) out.limited = Math.round(m.limited * 10) / 10;
      if (Object.keys(m.master).length) out.master = m.master;
      if (!i.raw && m.master.loudness !== undefined && l.integrated !== null) {
        const drift = l.integrated - m.master.loudness;
        out.drift = Math.round(drift * 10) / 10;
        if (Math.abs(drift) > DRIFT)
          out.note = `the mix is ${Math.abs(drift).toFixed(1)} LU ${drift > 0 ? 'over' : 'under'} the ${m.master.loudness} LUFS it was brought to: normalize_loudness again`;
      }
      if ((l.truePeak ?? -Infinity) > 0) out.warning = `the true peak is ${l.truePeak!.toFixed(1)} dBTP, over 0: it clips once decoded`;
      return out;
    },
  }),
  rpcOperation<'normalize_loudness', Prepared | null>('normalize_loudness', {
    idempotent: true,
    fr: 'FR4',
    description:
      "Bring a composition's sound to a loudness target: its mix is measured once (ITU-R BS.1770) and the one gain that lands it on the target is written on its <Composition> (loudnessGain, dB), with the target (loudness, LUFS) and the true-peak ceiling its limiter holds (truePeak, dBTP). The Studio's preview plays it at once and every render writes it; the mix keeps its own balance, and only peaks the gain pushes over the ceiling are limited (3 ms look-ahead, 100 ms release, 4× oversampled). The gain rises at most max_gain dB (default 20). Measure it again after changing the sounds (measure_loudness says when it has moved more than 1 LU). preset: streaming (−14 LUFS, −1 dBTP: Spotify, YouTube), apple (−16, −1), podcast (−16, −1), broadcast (−23, −1: EBU R 128), atsc (−24, −2: ATSC A/85); or loudness and truePeak. A render at 128 kbps or less limits a dB lower. off: take the master away. elements: bring each named sound alone to the target by its volume instead (a keyed volume has each key scaled), as dialogue clips are matched to one level; no limiter holds a single sound, so its gain stops where its true peak meets the ceiling. The master is left as it is.",
    mutates: true,
    positional: ['composition', 'preset'],
    prepare: async (ctx, i) => {
      if (i.off) return null;
      const rel = tsxComposition(ctx, i.composition);
      const p = LOUDNESS_PRESETS[(i.preset ?? 'streaming') as LoudnessPreset];
      const target = { loudness: i.loudness ?? p.loudness, truePeak: i.truePeak ?? p.truePeak, maxGain: i.max_gain ?? MAX_GAIN };
      if (i.elements) return { target, sounds: await soundsOf(ctx.project.dir, rel, i.composition, i.elements) };
      return { target, normalized: await normalizeComposition(ctx.project.dir, rel, target) };
    },
    run: (ctx, i, prepared) => {
      const rel = tsxComposition(ctx, i.composition);
      let tree = readTsx(ctx.project.dir, rel).tree;
      const root = tree.root[0]!;
      const set = (attr: string, v: number | null) => {
        tree = ok(editTree(tree, { edit: 'attr', element: root.id, attr, value: v === null ? null : attrSource(+v.toFixed(2)) }));
      };
      if (!prepared) {
        if (i.elements) throw new Error("off takes the composition's master away; a sound's volume stays as normalized (set_props to change it)");
        for (const a of ['loudness', 'loudnessGain', 'truePeak']) if (root.attrs[a] !== undefined) set(a, null);
        writeTsxTree(ctx.project.dir, rel, tree);
        return { composition: i.composition, off: true };
      }
      if ('sounds' in prepared) {
        const { target } = prepared;
        const done: SoundNormalized[] = [];
        for (const { element, loudness: l } of prepared.sounds) {
          if (l.silent || l.integrated === null)
            throw new Error(`${element} is silent (nothing above −70 LUFS): there is nothing to bring to ${target.loudness} LUFS`);
          const found = findElement(tree, element);
          if ('why' in found) throw refused(found);
          const at = found.path.join('/');
          const src = found.el.attrs.volume;
          const v = src === undefined ? { kind: 'number' as const, n: 1 } : valueOf(src, fpsOf(tree));
          if (v.kind !== 'number' && !(v.kind === 'keys' && v.numeric))
            throw new Error(`${element}'s volume is worked out (${src}): set its volume to a number or keyframes to normalize it`);
          const levels = v.kind === 'number' ? [v.n] : v.stops.map((k) => k.value as number);
          const { gain, held } = soundGain(l, target, Math.max(...levels, 1e-6));
          const by = 10 ** (gain / 20);
          const next =
            v.kind === 'number'
              ? { kind: 'number' as const, n: +(v.n * by).toFixed(4) }
              : { ...v, stops: v.stops.map((k) => ({ ...k, value: +((k.value as number) * by).toFixed(4) })) };
          tree = ok(editTree(tree, { edit: 'attr', element: at, attr: 'volume', value: sourceOf(next) }));
          const after = { integrated: r1(l.integrated + gain), truePeak: r1(l.truePeak === null ? null : l.truePeak + gain) };
          done.push({
            element,
            before: { integrated: r1(l.integrated), truePeak: r1(l.truePeak) },
            after,
            gain: +gain.toFixed(2),
            volume: next.kind === 'number' ? next.n : 'keyed',
            ...(held ? { note: `${held}: it ends ${after.integrated} LUFS, under the target` } : {}),
          });
        }
        writeTsxTree(ctx.project.dir, rel, tree);
        return { composition: i.composition, loudness: target.loudness, truePeak: target.truePeak, sounds: done };
      }
      const { target, normalized: n } = prepared;
      if (n.before.silent) throw new Error(`${i.composition} is silent (nothing above −70 LUFS): there is nothing to bring to ${target.loudness} LUFS`);
      // what it was brought to, which a capped gain leaves under the target: measure_loudness tells drift from it
      const reached = n.after.integrated ?? target.loudness;
      set('loudness', Math.round(reached * 10) / 10);
      set('loudnessGain', n.gain);
      set('truePeak', target.truePeak);
      writeTsxTree(ctx.project.dir, rel, tree);
      return {
        composition: i.composition,
        loudness: target.loudness,
        gain: +n.gain.toFixed(2),
        truePeak: target.truePeak,
        before: { integrated: r1(n.before.integrated), truePeak: r1(n.before.truePeak) },
        after: { integrated: r1(n.after.integrated), truePeak: r1(n.after.truePeak), range: r1(n.after.range) },
        ...(n.limited < 0 ? { limited: Math.round(n.limited * 10) / 10 } : {}),
        ...(n.capped ? { note: `raised only ${MAX_GAIN} dB (max_gain): the mix ends ${r1(n.after.integrated)} LUFS, under the target` } : {}),
      };
    },
  }),
];
