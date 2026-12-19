// How a film's sound is written (ops/encode.ts writes it, the Studio's export dialog offers it): the sound codecs a
// video's file carries, and the files a sound is written to by itself (export_sound) with their bitrates, bit depths
// and sample rates.
export const AUDIO_CODECS = ['aac', 'opus', 'pcm', 'none'] as const;
export type AudioCodec = (typeof AUDIO_CODECS)[number];
/** The sound codecs each video codec's file carries, its default first: an MP4 AAC, a WebM Opus, a ProRes .mov AAC or
 * 24-bit PCM (what editors take from ProRes); any of them can leave the sound out. */
export const AUDIO_CODECS_OF: Record<'h264' | 'h265' | 'vp9' | 'prores', readonly AudioCodec[]> = {
  h264: ['aac', 'none'],
  h265: ['aac', 'none'],
  vp9: ['opus', 'none'],
  prores: ['aac', 'pcm', 'none'],
};
/** A film's sound written by itself (export_sound): WAV and FLAC are lossless (16- or 24-bit), M4A (AAC), MP3 and
 * Opus (in Ogg) lossy at a bitrate. */
export const SOUND_FORMATS = ['wav', 'flac', 'm4a', 'mp3', 'opus'] as const;
export type SoundFormat = (typeof SOUND_FORMATS)[number];
export const LOSSLESS_SOUND: readonly SoundFormat[] = ['wav', 'flac'];
/** What a sound file is written with when nothing else is asked: 24-bit at 48 kHz, the film's mix as it is, and each
 * lossy format at the bitrate that is transparent for it. */
export const SOUND_DEFAULTS = { depth: 24, rate: 48_000, kbps: { m4a: 192, mp3: 192, opus: 128 } } as const;
export type SoundFile = { format: SoundFormat; kbps?: number; depth?: 16 | 24; rate?: 44_100 | 48_000 };
/** Why a sound file cannot be written so, or undefined when it can: a bitrate is a lossy format's, a bit depth a
 * lossless one's, and Opus is always 48 kHz. */
export function soundFileRefusal(s: SoundFile): string | undefined {
  const lossless = LOSSLESS_SOUND.includes(s.format);
  if (lossless && s.kbps !== undefined) return `${s.format} is lossless: it takes depth (16 or 24), not a bitrate`;
  if (!lossless && s.depth !== undefined) return `${s.format} is lossy: it takes a bitrate (kbps), not depth`;
  if (s.format === 'opus' && s.rate !== undefined && s.rate !== 48_000) return 'opus is always 48 kHz: leave out rate or use another format';
  return undefined;
}
