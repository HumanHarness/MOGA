// A TSX composition's sound measured, and brought to a loudness target (docs/decisions/media.md#loudness): its sounds
// as the engine places them (moga_format::sounds, in the compiled summary) mixed by the engine's mixer, the one an export
// mixes with (moga-gpu --mix), so what is measured here is what a render writes. measure_loudness reads it through the
// composition's master; normalize_loudness measures it without the master's gain and works out the one gain that brings
// it to the target under its true-peak ceiling (engine/src/loudness.rs `normalize`), which the operation then writes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { heardFor, type PlacedSound } from '../core/sound-track.ts';
import type { Loudness, SoundMaster } from '../core/sound-track.ts';
import { engineMissing } from './engine-package.ts';
import { engineBinary, engineMemoryArgs } from './engine-render.ts';
import { hasSound } from './sound-mix.ts';
import { RATE, conformSound } from './sound-conform.ts';
import { soundSamples } from './denoise-job.ts';
import { runBeside } from './run-beside.ts';
import { srcFile } from './media-ids.ts';
import { compileTsx } from './tsx-compile.ts';

/** A composition's sound track as compiled: its sounds placed, each as long as it is heard, and its master. */
export async function trackOf(dir: string, rel: string): Promise<{ sounds: PlacedSound[]; master: SoundMaster; duration: number }> {
  const s = await compileTsx(dir, rel);
  const c = s.composition as (NonNullable<typeof s.composition> & { sounds?: PlacedSound[]; master?: SoundMaster }) | null;
  if (!c) throw new Error(`${rel} does not compile: ${s.diagnostics.map((d) => d.message).join('; ')}`);
  const sounds = await heardFor(c.sounds ?? [], async (x) => {
    const file = srcFile(dir, x.src);
    if (!fs.existsSync(file)) throw new Error(`sound ${x.src} not found`);
    if (x.video && !(await hasSound(file))) return 0;
    return (await conformSound(dir, file)).frames / RATE;
  });
  return { sounds, master: c.master ?? {}, duration: c.duration };
}

/** What the engine's normalize did (engine/src/loudness.rs `Normalized`). */
export type Normalized = { before: Loudness; after: Loudness; gain: number; capped: boolean; limited: number };

/** The mix of `sounds` over [0, len) seconds through `master`, or brought to `normalize`, as the engine answers it. */
async function engineMix(
  dir: string,
  sounds: PlacedSound[],
  len: number,
  ask: { master?: SoundMaster; normalize?: object },
  from = 0,
): Promise<Record<string, unknown>> {
  if (!fs.existsSync(engineBinary())) throw new Error(engineMissing());
  const placed = [];
  for (const s of sounds) placed.push({ ...s, src: (await soundSamples(dir, srcFile(dir, s.src), s.effects)).file });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-loudness-'));
  try {
    const spec = path.join(work, 'mix.json');
    fs.writeFileSync(spec, JSON.stringify({ sounds: placed, from, len, ...ask }));
    const r = await runBeside(engineBinary(), ['--mix', spec, path.join(work, 'mix.f32'), ...engineMemoryArgs()]);
    if (r.status) throw new Error(`moga-gpu --mix: ${(r.stderr || r.error?.message || '').trim()}`);
    return JSON.parse(r.stdout.toString()) as Record<string, unknown>;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

const SILENT: Loudness = { integrated: null, range: 0, truePeak: null, maxMomentary: null, maxShortTerm: null, silent: true };

/** The composition's loudness as a render writes it: through its master (or none, `raw`). */
export async function measureComposition(dir: string, rel: string, raw = false): Promise<{ loudness: Loudness; limited: number; master: SoundMaster }> {
  const t = await trackOf(dir, rel);
  if (!t.sounds.length) return { loudness: SILENT, limited: 0, master: t.master };
  const said = await engineMix(dir, t.sounds, t.duration, { master: raw ? {} : t.master });
  return { loudness: (said.loudness as Loudness) ?? SILENT, limited: (said.limited as number) ?? 0, master: t.master };
}

/** The gain that brings the composition's mix (without its master) to `loudness` LUFS under `truePeak` dBTP, raised at
 * most `maxGain` dB, and what the mix measures then. */
export async function normalizeComposition(dir: string, rel: string, target: { loudness: number; truePeak: number; maxGain: number }): Promise<Normalized> {
  const t = await trackOf(dir, rel);
  if (!t.sounds.length) return { before: SILENT, after: SILENT, gain: 0, capped: false, limited: 0 };
  const said = await engineMix(dir, t.sounds, t.duration, {
    normalize: { integrated: target.loudness, truePeak: target.truePeak, maxGain: target.maxGain },
  });
  return said.normalized as Normalized;
}

/** One element's sound heard alone, as it plays in the composition (its volume, fades and speed), without the
 * composition's master: over the stretch it is heard, so the silence around it does not count. Null when the element
 * plays no sound there (no such sound, or its file has none). */
export async function measureSound(dir: string, rel: string, element: string): Promise<Loudness | null> {
  const t = await trackOf(dir, rel);
  const own = t.sounds.filter((s) => s.id === element);
  if (!own.length) return null;
  const from = Math.min(...own.map((s) => s.at));
  const to = Math.max(...own.map((s) => s.at + s.dur));
  const said = await engineMix(dir, own, to - from, { master: {} }, from);
  return (said.loudness as Loudness) ?? SILENT;
}
