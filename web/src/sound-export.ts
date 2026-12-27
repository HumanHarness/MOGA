// ops/sound-export.ts in the tab (DP9): a composition's sound written by itself, mixed by the engine as a film's is
// here (engine-draw.ts engineSound) and written with Mediabunny over WebCodecs instead of ffmpeg: WAV (16- or 24-bit PCM), M4A (AAC) or Opus (in Ogg). MP3 and FLAC
// are written where this browser can encode them, and otherwise refused, saying to export from the desktop app. The
// mix is 48 kHz, so that is the rate written.
import {
  AudioSample,
  AudioSampleSource,
  FlacOutputFormat,
  Mp3OutputFormat,
  Mp4OutputFormat,
  OggOutputFormat,
  Output,
  StreamTarget,
  WavOutputFormat,
  canEncodeAudio,
  type AudioCodec,
} from 'mediabunny';
import { soundReport, type SoundReport } from '../../core/sound-track.ts';
import { LOSSLESS_SOUND, SOUND_DEFAULTS, type SoundFile } from '../../ops/encode.ts';
import type { Project, Target } from '../../ops/project.ts';
import { fileStream, soundPackets } from '../../runtime/engine-export.ts';
import { drawnOf, engineSound } from './engine-draw.ts';
import { exportFile } from './export-file.ts';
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
  m4a: () => ({ format: new Mp4OutputFormat({ fastStart: 'reserve' }), codec: 'aac' as AudioCodec }),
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
  const { seconds, mixed } = await engineSound(drawnOf(project, tg), o.range, kbps, async (mix, fps) => {
    if (!mix) throw new Error(say('web.export_sound_silent'));
    const seconds = (o.range.toFrame - o.range.fromFrame) / fps;
    const mixed = await exportFile(o.out, async (write) => {
      const output = new Output({ format, target: new StreamTarget(fileStream(write)) });
      const source = new AudioSampleSource({ codec, ...(kbps && { bitrate: kbps * 1000 }) });
      output.addAudioTrack(source, { maximumPacketCount: soundPackets(seconds) });
      try {
        await output.start();
        let frames = 0;
        for (let pcm = mix.next(); pcm; pcm = mix.next()) {
          const sample = new AudioSample({ data: pcm, format: 'f32', numberOfChannels: 2, sampleRate: rate, timestamp: frames / rate });
          try {
            await source.add(sample);
          } finally {
            sample.close();
          }
          frames += pcm.length / 2;
        }
        source.close();
        await output.finalize();
      } catch (e) {
        await output.cancel();
        throw e;
      }
      return soundReport(mix.finish());
    });
    return { seconds, mixed };
  });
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
