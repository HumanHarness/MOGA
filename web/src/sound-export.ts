// ops/sound-export.ts in the tab (DP9): a composition's sound written by itself, mixed as a film's is here (a TSX
// composition's by the engine, engine-draw.ts engineSound; a JSON one's in Web Audio, export.ts mixSounds) and written
// with Mediabunny over WebCodecs instead of ffmpeg: WAV (16- or 24-bit PCM), M4A (AAC) or Opus (in Ogg). MP3 and FLAC
// are written where this browser can encode them, and otherwise refused, saying to export from the desktop app. The
// mix is 48 kHz, so that is the rate written.
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'buffer';
import {
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  FlacOutputFormat,
  Mp3OutputFormat,
  Mp4OutputFormat,
  OggOutputFormat,
  Output,
  WavOutputFormat,
  canEncodeAudio,
  type AudioCodec,
} from 'mediabunny';
import { soundReport, type SoundReport } from '../../core/sound-track.ts';
import type { Sound } from '../../core/types.ts';
import { LOSSLESS_SOUND, SOUND_DEFAULTS, type SoundFile } from '../../ops/encode.ts';
import type { Project, Target } from '../../ops/project.ts';
import { tsxTarget } from '../../ops/tsx-target.ts';
import { engineSound } from './engine-draw.ts';
import { mixSounds } from './export.ts';
import { say } from './words.ts';

export type SoundExport = SoundFile & { out: string; range: { fromFrame: number; toFrame: number } };
export type SoundWritten = {
  out: string;
  format: SoundFile['format'];
  seconds: number;
  rate: number;
  kbps?: number;
  depth?: 16 | 24;
  sound?: SoundReport;
};

/** Each format's file and the codec written into it. */
const FORMAT = {
  wav: (deep: boolean) => ({ format: new WavOutputFormat(), codec: (deep ? 'pcm-s24' : 'pcm-s16') as AudioCodec }),
  flac: () => ({ format: new FlacOutputFormat(), codec: 'flac' as AudioCodec }),
  m4a: () => ({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), codec: 'aac' as AudioCodec }),
  mp3: () => ({ format: new Mp3OutputFormat(), codec: 'mp3' as AudioCodec }),
  opus: () => ({ format: new OggOutputFormat(), codec: 'opus' as AudioCodec }),
};

export async function exportSound(project: Project, tg: Target, o: SoundExport): Promise<SoundWritten> {
  const rate = 48_000;
  if (o.rate !== undefined && o.rate !== rate) throw new Error(say('web.export_sound_rate'));
  const lossless = LOSSLESS_SOUND.includes(o.format);
  const kbps = lossless ? undefined : (o.kbps ?? SOUND_DEFAULTS.kbps[o.format as keyof typeof SOUND_DEFAULTS.kbps]);
  const depth = lossless ? (o.depth ?? SOUND_DEFAULTS.depth) : undefined;
  const { format, codec } = FORMAT[o.format](depth === 24);
  const config = { numberOfChannels: 2, sampleRate: rate, ...(kbps && { bitrate: kbps * 1000 }) };
  if (!(await canEncodeAudio(codec, config))) throw new Error(say('web.export_sound_format', { format: o.format }));
  const rel = tsxTarget(project.dir, tg);
  let sample: AudioSample | null = null;
  let mixed: SoundReport | undefined;
  let fps: number;
  if (rel) {
    const drawn = await engineSound(project.dir, rel, o.range, kbps);
    const m = drawn.mix;
    fps = drawn.fps;
    if (m) {
      sample = new AudioSample({ data: m.pcm, format: 'f32', numberOfChannels: 2, sampleRate: rate, timestamp: 0 });
      mixed = soundReport(m.loudness && { loudness: m.loudness, limited: m.limited ?? 0 });
    }
  } else {
    const c = project.compiled(tg);
    fps = c.meta.fps;
    const sounds = (c.meta.sounds ?? []) as Sound[];
    const m = sounds.length ? await mixSounds(project.dir, sounds, o.range.fromFrame / fps, (o.range.toFrame - o.range.fromFrame) / fps) : null;
    if (m) {
      if (m.sampleRate !== rate) throw new Error(say('web.export_sound_rate'));
      const data = new Float32Array(m.channels[0].length * 2);
      data.set(m.channels[0], 0);
      data.set(m.channels[1], m.channels[0].length);
      sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: m.sampleRate, timestamp: 0 });
    }
  }
  const seconds = (o.range.toFrame - o.range.fromFrame) / fps;
  if (!sample) throw new Error(say('web.export_sound_silent'));
  const output = new Output({ format, target: new BufferTarget() });
  const source = new AudioSampleSource({ codec, ...(kbps && { bitrate: kbps * 1000 }) });
  output.addAudioTrack(source);
  await output.start();
  try {
    await source.add(sample);
  } finally {
    sample.close();
  }
  source.close();
  await output.finalize();
  fs.mkdirSync(path.dirname(o.out), { recursive: true });
  fs.writeFileSync(o.out, Buffer.from((output.target as BufferTarget).buffer!));
  return {
    out: o.out,
    format: o.format,
    seconds: +seconds.toFixed(3),
    rate,
    ...(kbps !== undefined && { kbps }),
    ...(depth !== undefined && { depth: depth as 16 | 24 }),
    ...(mixed && { sound: mixed }),
  };
}
