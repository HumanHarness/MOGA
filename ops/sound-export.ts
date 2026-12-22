// A composition's sound written by itself (FR4, export_sound): its audio elements and its videos' own sound mixed over
// a stretch, through its master, and written as WAV, FLAC, M4A, MP3 or Opus (ops/encode.ts soundFileArgs). The mix is
// the one a render puts under its picture (ops/sound-mix.ts): a TSX composition's sounds as the engine places them
// (ops/engine-draw.ts engineSoundOf), a JSON one's compiled meta.sounds. The web version writes the same files with
// Mediabunny (web/src/sound-export.ts).
import fs from 'node:fs';
import path from 'node:path';
import { soundReport, type SoundReport } from '../core/sound-track.ts';
import type { Sound } from '../core/types.ts';
import { engineSoundOf } from './engine-draw.ts';
import { LOSSLESS_SOUND, SOUND_DEFAULTS, type SoundFile } from './encode.ts';
import type { Project, Target } from './project.ts';
import { writeSoundFile } from './sound-mix.ts';
import { tsxTarget } from './tsx-target.ts';

export type SoundExport = SoundFile & { out: string; range: { fromFrame: number; toFrame: number } };
/** What was written: the file, its length, and how (bitrate for a lossy one, bit depth for a lossless one). */
export type SoundWritten = {
  out: string;
  format: SoundFile['format'];
  seconds: number;
  rate: number;
  kbps?: number;
  depth?: 16 | 24;
  /** the mix's loudness as written, after the composition's master */
  sound?: SoundReport;
};

/** The sound of frames [fromFrame, toFrame) of a composition, written to `out` (moved into place once whole). */
export async function exportSound(project: Project, tg: Target, o: SoundExport): Promise<SoundWritten> {
  const dir = project.dir;
  const rel = tsxTarget(dir, tg);
  const { sounds, master, fps } = rel
    ? await engineSoundOf(dir, rel)
    : (() => {
        const c = project.compiled(tg);
        return { sounds: (c.meta.sounds ?? []) as Sound[], master: {}, fps: c.meta.fps };
      })();
  const from = o.range.fromFrame / fps;
  const len = (o.range.toFrame - o.range.fromFrame) / fps;
  if (!sounds.length) throw new Error('nothing sounds in this composition: it has no audio element and no video with sound of its own');
  fs.mkdirSync(path.dirname(o.out), { recursive: true });
  const partial = path.join(path.dirname(o.out), `.${path.basename(o.out)}.${process.pid}.partial`);
  try {
    const written = await writeSoundFile(dir, sounds, from, len, master, partial, o);
    if (!written) throw new Error(`nothing sounds between ${from.toFixed(2)} s and ${(from + len).toFixed(2)} s`);
    fs.renameSync(partial, o.out);
    const sound = soundReport(written.mixed);
    const lossless = LOSSLESS_SOUND.includes(o.format);
    return {
      out: o.out,
      format: o.format,
      seconds: +len.toFixed(3),
      rate: o.format === 'opus' ? 48_000 : (o.rate ?? SOUND_DEFAULTS.rate),
      ...(lossless ? { depth: o.depth ?? SOUND_DEFAULTS.depth } : { kbps: o.kbps ?? SOUND_DEFAULTS.kbps[o.format as keyof typeof SOUND_DEFAULTS.kbps] }),
      ...(sound && { sound }),
    };
  } finally {
    fs.rmSync(partial, { force: true });
  }
}
