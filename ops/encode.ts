// How a render's frames become a video file (FR4): the codecs (H.264 and H.265 in MP4, VP9 in WebM, ProRes in .mov),
// what final and draft encode with, ffmpeg's arguments for each, and the part of the frame a render of one element
// keeps. ops/render.ts runs the encoder; the web version's export (web/src/export.ts) reads the same settings.
// The frame rate goes to ffmpeg as a fraction (rateArg: 29.97 is 30000/1001); 29.97 and 59.94 carry drop-frame timecode.
import { dropFrame, rateArg } from '../core/rate.ts';
export { rateArg };
/** A timecode track for MP4 and .mov at 29.97 and 59.94, marked drop-frame (the `;`), as editors expect of NTSC. */
const timecodeArgs = (fps: number) => (dropFrame(fps) ? ['-timecode', '00:00:00;00'] : []);
/** How a video is encoded, beyond final or draft: the codec, quality (CRF) or a target bitrate, the encoder's speed, the
 * keyframe interval and the sound's bitrate. Each one left out takes final's (or draft's) value. */
export type Encode = {
  /** h264 and h265 write an MP4; vp9 a WebM and prores (ProRes: 4444 when transparent, 422 HQ otherwise) a .mov,
   * the two that keep a transparent render's alpha. */
  codec?: Codec;
  /** Constant quality, 0 (lossless) to 51; lower is better and larger. ProRes has none. */
  crf?: number;
  /** A target bitrate in kbps instead of a constant quality. */
  bitrate?: number;
  preset?: (typeof PRESETS)[number];
  /** Ask Apple’s HEVC encoder to favour speed over quality. */
  prioritizeSpeed?: boolean;
  /** Seconds between keyframes. */
  keyframe?: number;
  /** The sound's bitrate in kbps. */
  audio?: number;
  /** The colour the film leaves in (docs/decisions/colour.md#in-and-out): sdr (BT.709, the default), p3 (Display P3),
   * pq or hlg (HDR, BT.2020, 10-bit: h265 or prores). Only MOGA's engine writes anything but sdr. */
  colour?: Colour;
};
export const CODECS = ['h264', 'h265', 'vp9', 'prores'] as const;
export const COLOURS = ['sdr', 'p3', 'pq', 'hlg'] as const;
export type Colour = (typeof COLOURS)[number];
/** Why a film cannot be written in this colour with this codec, or undefined when it can: only the engine writes
 * anything but sdr, into an MP4 (H.264 or H.265) or ProRes, and HDR is 10-bit, which H.264 never is on a hardware
 * encoder. */
export function colourRefusal(colour: Colour | undefined, codec: Codec, transparent: boolean): string | undefined {
  if (!colour || colour === 'sdr') return undefined;
  if (transparent) return `a transparent render is sdr: ${colour} is written only without alpha`;
  if (codec === 'vp9') return `${colour} is written as h265 (MP4) or prores (.mov), not vp9`;
  if (codec === 'h264' && colour !== 'p3') return `${colour} is HDR, which is 10-bit: use codec h265 or prores`;
  return undefined;
}
export type Codec = (typeof CODECS)[number];
/** The codecs that keep an alpha channel. */
export const ALPHA_CODECS: readonly Codec[] = ['vp9', 'prores'];
/** The file a codec writes into. */
export const videoExt = (codec: Codec | undefined): 'mp4' | 'webm' | 'mov' => (codec === 'vp9' ? 'webm' : codec === 'prores' ? 'mov' : 'mp4');
export const PRESETS = ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow'] as const;
/** What final and draft are, so the Studio can show them and a person start from one. */
/** Loudness targets a film is brought to (normalize_loudness, docs/decisions/media.md#loudness): integrated loudness
 * (LUFS, ITU-R BS.1770) and the true peak's ceiling (dBTP). streaming: Spotify's and YouTube's −14 (Spotify asks for
 * −1 dBTP); apple: Apple's −16 ±1 with −1 dBTP (Apple Podcasts' audio requirements); podcast: the same −16; broadcast:
 * EBU R 128's −23 with −1; atsc: ATSC A/85's −24 with −2. */
export const LOUDNESS_PRESETS = {
  streaming: { loudness: -14, truePeak: -1 },
  apple: { loudness: -16, truePeak: -1 },
  podcast: { loudness: -16, truePeak: -1 },
  broadcast: { loudness: -23, truePeak: -1 },
  atsc: { loudness: -24, truePeak: -2 },
} as const;
export type LoudnessPreset = keyof typeof LOUDNESS_PRESETS;
/** Sound encoded at this many kbps or fewer peaks higher once decoded: its ceiling is a dB lower (Spotify keeps 1 dB
 * of headroom for lossy encodings). */
export const LOW_KBPS = 128;
/** The ceiling a master's `truePeak` comes to in sound encoded at `kbps`. */
export function ceilingAt(truePeak: number, kbps: number): number {
  return kbps <= LOW_KBPS ? truePeak - 1 : truePeak;
}

export const ENCODE_DEFAULTS = {
  final: { codec: 'h264', crf: 18, preset: 'veryfast', keyframe: 2, audio: 192 },
  draft: { codec: 'h264', crf: 26, preset: 'ultrafast', keyframe: 2, audio: 128 },
} as const;
/** x264's speeds as libvpx's cpu-used (0 slowest, 8 fastest). */
const VPX_SPEED: Record<(typeof PRESETS)[number], number> = {
  ultrafast: 8,
  superfast: 7,
  veryfast: 6,
  faster: 5,
  fast: 4,
  medium: 3,
  slow: 2,
  slower: 1,
  veryslow: 0,
};
/** ffmpeg's video arguments for an encode (with alpha: the codec keeps the frames' transparency). */
export function encodeArgs(fps: number, fast: boolean, e: Encode = {}, alpha = false): string[] {
  const d = ENCODE_DEFAULTS[fast ? 'draft' : 'final'];
  const codec = e.codec ?? d.codec;
  const g = ['-g', String(Math.max(1, Math.round(fps * (e.keyframe ?? d.keyframe))))];
  if (codec === 'prores')
    // ProRes is intra-only and has no CRF: the profile sets the quality (4444 carries alpha), draft is the lighter 422 LT.
    // ffmpeg's prores_aw, not prores_ks: on the example films it encodes 4-6x faster with frame threads, writes smaller
    // files, and is as close to the frames (HQ and LT a little closer; 4444 above 67 dB PSNR, alpha exact at 8 bits).
    // It takes its profiles as numbers: 1 LT, 3 HQ, 4 4444.
    return ['-c:v', 'prores_aw', '-profile:v', alpha ? '4' : fast ? '1' : '3', '-vendor', 'apl0', ...timecodeArgs(fps)];
  const rate = e.bitrate
    ? ['-b:v', `${Math.round(e.bitrate)}k`, '-maxrate', `${Math.round(e.bitrate * 1.5)}k`, '-bufsize', `${Math.round(e.bitrate * 2)}k`]
    : ['-crf', String(e.crf ?? d.crf)];
  // libvpx's good mode stops at cpu-used 5 (6 and above encode exactly as 5): the faster speeds are its realtime mode,
  // which on the example films encodes about 3x faster at the same quality (PSNR within 0.05 dB) in larger files
  const speed = VPX_SPEED[e.preset ?? d.preset];
  if (codec === 'vp9')
    return [
      '-c:v',
      'libvpx-vp9',
      '-deadline',
      speed > 5 ? 'realtime' : 'good',
      '-cpu-used',
      String(speed),
      '-row-mt',
      '1',
      // a constant quality in libvpx is a CRF with no bitrate cap
      ...(e.bitrate ? rate : [...rate, '-b:v', '0']),
      ...g,
      ...(alpha ? ['-auto-alt-ref', '0'] : []),
    ];
  const h265 = codec === 'h265';
  return [
    '-c:v',
    h265 ? 'libx265' : 'libx264',
    '-preset',
    e.preset ?? d.preset,
    ...rate,
    ...g,
    ...(h265 ? ['-tag:v', 'hvc1', '-x265-params', 'log-level=error'] : []),
    ...timecodeArgs(fps),
  ];
}
/** The pixel format a codec is written in: 4:2:0 for delivery, ProRes' own, and each with alpha when it keeps it. */
export function pixelFormat(codec: Codec | undefined, alpha: boolean): string {
  if (codec === 'prores') return alpha ? 'yuva444p10le' : 'yuv422p10le';
  return alpha && codec === 'vp9' ? 'yuva420p' : 'yuv420p';
}
/** A rectangle of the frame, in its pixels: what a render of one element keeps. */
export type Crop = { x: number; y: number; w: number; h: number };
/** A crop in composition pixels as the pixels of a render at scale: even sides (as 4:2:0 wants), inside the frame. */
/** The crop a video needs at a pixel scale: the part asked for, or, when the whole frame comes out an odd number of
 * pixels wide or high (0.5 of 1350 is 675), the whole frame cut to even sizes, since H.264, H.265 and VP9 take only
 * even ones; none when the frame is even already. */
export function frameCrop(W: number, H: number, scale: number, crop?: Crop): Crop | undefined {
  if (crop) return scaleCrop(crop, scale, W, H);
  return Math.round(W * scale) % 2 || Math.round(H * scale) % 2 ? scaleCrop({ x: 0, y: 0, w: W, h: H }, scale, W, H) : undefined;
}

export function scaleCrop(c: Crop, scale: number, W: number, H: number): Crop {
  const fw = Math.round(W * scale),
    fh = Math.round(H * scale);
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
  // the part of the box inside the frame
  const x = Math.min(fw - 2, Math.max(0, Math.round(c.x * scale))),
    y = Math.min(fh - 2, Math.max(0, Math.round(c.y * scale)));
  const w = even(Math.min(fw, Math.round((c.x + c.w) * scale)) - x),
    h = even(Math.min(fh, Math.round((c.y + c.h) * scale)) - y);
  return { x, y, w, h };
}
