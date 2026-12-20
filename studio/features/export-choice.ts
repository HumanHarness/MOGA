// The export dialog's sound choices as plain values (features/export-encoding.tsx, features/export-sound.tsx): what
// each pick does to the others, and what the dialog asks render and export_sound for. No UI here, so a monkey walk
// (test/export-sound-monkey.test.ts) clicks through every pick and holds each request to what the operations take.
import { AUDIO_CODECS_OF, LOSSLESS_SOUND, SOUND_DEFAULTS, type AudioCodec, type SoundFormat } from '../../core/sound-formats.ts';

export type VideoCodec = keyof typeof AUDIO_CODECS_OF;
/** The bitrates offered for each lossy sound codec under a picture (kbps): AAC's usual steps, and Opus's, which
 * sounds as good lower. PCM and none have none. */
export const AUDIO_KBPS: Partial<Record<AudioCodec, readonly number[]>> = { aac: [96, 128, 160, 192, 256, 320], opus: [64, 96, 128, 160, 192, 256] };
/** The step in `steps` nearest `kbps`; `kbps` itself when there are no steps. */
export const nearest = (steps: readonly number[], kbps: number) => steps.reduce((a, b) => (Math.abs(b - kbps) < Math.abs(a - kbps) ? b : a), steps[0] ?? kbps);
/** A film's sound once its sound codec is `sound`: the bitrate moved to that codec's nearest step. */
export const soundPicked = (sound: AudioCodec, kbps: number) => ({ sound, audio: nearest(AUDIO_KBPS[sound] ?? [], kbps) });
/** A film's sound once its video codec is `codec`: kept when that file carries it, else the file's own. */
export const soundForCodec = (codec: VideoCodec, sound: AudioCodec, kbps: number) =>
  soundPicked(AUDIO_CODECS_OF[codec].includes(sound) ? sound : AUDIO_CODECS_OF[codec][0]!, kbps);
/** The sound as render's `encode` takes it: PCM has no bitrate, and no sound none. */
export const encodeSound = (sound: AudioCodec, audio: number) => ({ audioCodec: sound, ...(AUDIO_KBPS[sound] ? { audio } : {}) });

/** The sound file the dialog's 声音 writes. */
export type SoundChoice = { format: SoundFormat; kbps: number; depth: 16 | 24; rate: 44_100 | 48_000 };
export const SOUND_START: SoundChoice = { format: 'wav', kbps: 192, depth: SOUND_DEFAULTS.depth, rate: SOUND_DEFAULTS.rate };
/** The bitrates offered for each lossy sound file (kbps). */
export const SOUND_KBPS: Partial<Record<SoundFormat, readonly number[]>> = { m4a: [128, 192, 256, 320], mp3: [128, 192, 256, 320], opus: [64, 96, 128, 192] };
/** The formats offered: the web version writes WAV, M4A and Opus (web/src/sound-export.ts). */
export const soundFormats = (web: boolean): SoundFormat[] => (web ? ['wav', 'm4a', 'opus'] : ['wav', 'flac', 'm4a', 'mp3', 'opus']);
export const losslessSound = (s: SoundChoice) => LOSSLESS_SOUND.includes(s.format);
/** The choice once its format is `format`: a lossy one starts at its own default bitrate. */
export const soundFormatPicked = (s: SoundChoice, format: SoundFormat): SoundChoice => {
  const kbps = SOUND_DEFAULTS.kbps[format as keyof typeof SOUND_DEFAULTS.kbps];
  return { ...s, format, ...(kbps !== undefined && { kbps }) };
};
/** Opus is always 48 kHz, and so is the web version's mix. */
export const soundRateFixed = (s: SoundChoice, web: boolean) => web || s.format === 'opus';
/** What export_sound takes for the choice, besides the composition, its part and out. */
export const soundRequest = (s: SoundChoice, web: boolean) => ({
  format: s.format,
  ...(losslessSound(s) ? { depth: s.depth } : { kbps: s.kbps }),
  ...(soundRateFixed(s, web) ? {} : { rate: s.rate }),
});
