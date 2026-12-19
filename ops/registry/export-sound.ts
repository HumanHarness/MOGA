// A composition's sound written by itself as a sound file (FR4): WAV or FLAC (lossless, 16 or 24 bits), M4A (AAC),
// MP3 or Opus (lossy, at a bitrate), of the whole composition or a part of it. The Studio's Export dialog's 声音
// (studio/features/export-sound.tsx). The mix is the one a render puts under its picture (ops/sound-export.ts).
import path from 'node:path';
import { rpcOperation } from '../operation.ts';
import { soundFileRefusal } from '../encode.ts';
import { exportSound } from '../sound-export.ts';
import { range, rel, target } from './inputs.ts';

export const EXPORT_SOUND = rpcOperation('export_sound', {
  writes: true,
  idempotent: true,
  fr: 'FR4',
  description:
    "Write the sound of a composition, or one part of it (the time of an element, or from/to), by itself as a sound file: its audio elements and its videos' own sound mixed as render mixes them under the picture, through the composition's master (normalize_loudness). format wav (default) or flac is lossless, at depth 16 or 24 bits (default 24); m4a (AAC), mp3 and opus (in Ogg) are lossy, at kbps (default 192; opus 128; an mp3 at one of its steps, 32 to 320). rate is 48000 (default, the mix's) or 44100 (CD; opus is always 48000). out names the file (default out/<composition>[-part].<format>). Answers its length and the mix's loudness. Fails when nothing sounds in the stretch. To keep the sound with the picture, render with encode.audioCodec and encode.audio instead.",
  positional: ['composition'],
  run: async (ctx, i) => {
    const format = i.format ?? 'wav';
    const file = {
      format,
      ...(i.kbps !== undefined && { kbps: i.kbps }),
      ...(i.depth !== undefined && { depth: i.depth }),
      ...(i.rate !== undefined && { rate: i.rate }),
    };
    const refused = soundFileRefusal(file);
    if (refused) throw new Error(refused);
    if (i.out && path.extname(i.out).toLowerCase() !== '.' + format) throw new Error(`a ${format} sound is a .${format} file: name out <name>.${format}`);
    const rg = range(ctx, i);
    const name = path.basename(i.composition, '.tsx');
    const part = i.element ? `-${i.element}` : i.from !== undefined || i.to !== undefined ? `-f${rg.fromFrame}-${rg.toFrame}` : '';
    const out = path.resolve(ctx.project.dir, i.out || path.join(ctx.outDir, `${name}${part}.${format}`));
    const r = await exportSound(ctx.project, target(i), { ...file, out, range: rg });
    return { ...r, out: i.absolute_out ? r.out : rel(ctx, r.out), from: +rg.from.toFixed(3), to: +rg.to.toFixed(3) };
  },
});
