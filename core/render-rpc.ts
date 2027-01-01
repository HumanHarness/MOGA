// Rendering a composition to a video and following its job, as the Studio's export queue does: the inputs the operation
// registry and the Studio's Hono client share for render, jobs and cancel, and what each answers.
import type { SoundReport } from './sound-track.ts';
import { timeFields } from './timeline-rpc.ts';
import { AUDIO_CODECS, CODECS, COLOURS, PRESETS, SOUND_FORMATS } from '../ops/encode.ts';
import type { DeliveredView } from './project-colour.ts';

/** Input properties every render-like operation shares (ops/registry/inputs.ts S spreads them). */
export const renderFields = {
  element: { type: 'string', description: 'An element or nested composition id: limit to its time' },
  lang: {
    type: 'string',
    pattern: '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$',
    description: 'Language to show (e.g. en). Default: the source language the documents are written in; others come from locales/<lang>.json',
  },
  background: {
    type: 'boolean',
    default: false,
    description: 'Return a job at once and render in the background (MCP and HTTP only); follow it with jobs, stop it with cancel',
  },
} as const;

/** The display and view a render, exported frame or still is written through (ops/colour-views.ts deliveryFor,
 * docs/decisions/colour.md#views). */
export const viewField = {
  description:
    'The OpenColorIO display and view the frames are written through, once, after everything is composited: "project" (default) the delivery view the project keeps (set_delivery_view; MOGA\'s own output when it has none), "monitor" the view this computer\'s preview shows (bypass: MOGA\'s own output), "none" MOGA\'s own output, or { display, view } of the project\'s config (colour_views lists them). A view for SDR is written as encode colour sdr or p3, one for HDR as pq or hlg (say which); one that is not for a display is refused. Drawn by the MOGA engine: a TSX composition',
  anyOf: [
    { enum: ['project', 'monitor', 'none'] },
    {
      type: 'object',
      required: ['display', 'view'],
      additionalProperties: false,
      properties: { display: { type: 'string', minLength: 1 }, view: { type: 'string', minLength: 1 } },
    },
  ],
} as const;

const JOB = { type: 'string', description: 'The job id render or jobs returned (render-1)' } as const;

export const renderInputs = {
  render: {
    type: 'object',
    required: ['composition'],
    properties: {
      composition: timeFields.composition,
      element: renderFields.element,
      from: timeFields.time,
      to: timeFields.time,
      lang: {
        ...renderFields.lang,
        pattern: '^(all|[a-z]{2,3}(-[A-Za-z0-9]{2,8})*)$',
        description: renderFields.lang.description + '. "all" renders one video per language',
      },
      quality: { enum: ['final', 'draft'], default: 'final', description: 'final: x264 medium, CRF 18; draft: x264 ultrafast, CRF 26, for a quick check' },
      encode: {
        type: 'object',
        description:
          'Advanced encoding, over quality: codec (h264; h265 for smaller files; vp9 writes a WebM and prores a ProRes .mov, the two that keep transparency), crf (0-51, lower is better; h264 18 looks lossless, 23 is the usual default; ProRes has none) or bitrate (kbps, a target instead of a constant quality), preset (encoder speed: slower makes smaller files of the same quality), keyframe (seconds between keyframes), audioCodec (how the sound is written: aac, the default in MP4 and .mov; opus, a WebM’s; pcm, 24-bit lossless, in a ProRes .mov; none, no sound track), audio (the sound in kbps, AAC or Opus), colour (the colour the film leaves in: sdr, BT.709, the default; p3, Display P3; pq or hlg, HDR in BT.2020, 10-bit, codec h265 or prores; anything but sdr is drawn by the MOGA engine, which must draw the composition exactly, and is refused for a transparent, scaled or cut render). The web version encodes by bitrate: a crf there becomes a bitrate and preset does not apply; it has no ProRes and writes only sdr.',
        additionalProperties: false,
        properties: {
          codec: { enum: [...CODECS] },
          crf: { type: 'number', minimum: 0, maximum: 51 },
          bitrate: { type: 'number', minimum: 100, maximum: 200000 },
          preset: { enum: [...PRESETS] },
          prioritizeSpeed: {
            type: 'boolean',
            description: 'Ask Apple’s hardware H.265 encoder to favour speed. This can reduce picture quality. Off by default. Other encoders ignore the hint.',
          },
          keyframe: { type: 'number', minimum: 0.1, maximum: 60 },
          audio: { type: 'number', minimum: 32, maximum: 512 },
          audioCodec: { enum: [...AUDIO_CODECS] },
          colour: { enum: [...COLOURS] },
        },
      },
      view: viewField,
      alone: {
        type: 'boolean',
        default: false,
        description: 'With element: that element by itself, the frame cut to its box (the whole frame when it has no size)',
      },
      transparent: {
        type: 'boolean',
        default: false,
        description:
          'No ground: the video keeps its alpha channel (codec vp9, the default then, or prores). A composition whose background is "transparent" keeps it in vp9 or prores without this; in an MP4 it is black',
      },
      scale: { type: 'number', minimum: 0.25, maximum: 1, default: 1, description: 'Pixel scale of the video' },
      out: { type: 'string' },
      absolute_out: { type: 'boolean', description: 'Return the saved file’s absolute path in out (default: project-relative).' },
      unfinished: {
        enum: ['continue', 'restart'],
        description:
          'When an earlier render of this same call was cut off (a crash, a full disk, a cancel): continue finishes it with the composition as it was then, restart drops what it had made and begins again. Left out, it goes on by itself while nothing it is made from has changed, and is refused with why when something has',
      },
      background: renderFields.background,
    },
  },
  unfinished_exports: {
    type: 'object',
    properties: { drop: { type: 'string', description: 'The id of one of them: remove it and what it had made' } },
  },
  export_sound: {
    type: 'object',
    required: ['composition'],
    properties: {
      composition: timeFields.composition,
      element: renderFields.element,
      from: timeFields.time,
      to: timeFields.time,
      format: {
        enum: [...SOUND_FORMATS],
        default: 'wav',
        description:
          'wav and flac: lossless (depth 16 or 24 bits); m4a (AAC), mp3 and opus (Ogg): lossy, at a bitrate. The web version writes wav, m4a and opus',
      },
      kbps: {
        type: 'number',
        minimum: 32,
        maximum: 512,
        description: 'm4a, mp3 and opus: the bitrate (default 192; opus 128). An mp3 takes 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256 or 320',
      },
      depth: { enum: [16, 24], description: 'wav and flac: bits a sample (default 24)' },
      rate: { enum: [44100, 48000], description: 'Samples a second (default 48000, the mix’s; opus is always 48000; the web version writes 48000)' },
      out: { type: 'string', description: "Where to write it, its extension the format's. Default: out/<composition>[-part].<format>" },
      absolute_out: { type: 'boolean', description: 'Return the saved file’s absolute path in out (default: project-relative).' },
    },
  },
  jobs: {
    type: 'object',
    properties: {
      job: JOB,
      id: { type: 'string', description: 'Same as job' },
      wait: { type: 'boolean', default: false },
      cancel: { type: 'boolean', description: 'With job: stop it' },
    },
  },
  cancel: { type: 'object', properties: { job: JOB, id: { type: 'string', description: 'Same as job' } } },
} as const;

/** ops/render-jobs.ts's Job, as the Studio reads it (test/operation-rpc.types.ts keeps the two the same). */
export type JobStatus = 'running' | 'done' | 'failed' | 'cancelled';
export type Job = {
  code?: import('./error-code.ts').ErrorCode;
  args?: Record<string, string>;
  id: string;
  kind: string;
  input: unknown;
  status: JobStatus;
  saved?: false;
  /** A transcription fetching its model counts bytes; transcribing, it counts to 100. */
  stage?: 'queued' | 'probing' | 'encoding' | 'validating' | 'fetching' | 'transcribing';
  reason?: string;
  done: number;
  total: number;
  started: string;
  finished?: string;
  result?: unknown;
  error?: string;
};
/** A job still running when its call stopped waiting, with how to follow it. */
export type NotedJob = Job & { note?: string };

/** ops/render.ts's VideoResult (test/operation-rpc.types.ts keeps the two the same). */
export type VideoResult = {
  out: string;
  /** The video's size in pixels. */
  width?: number;
  height?: number;
  fromFrame: number;
  toFrame: number;
  frames: number;
  rendered: number;
  cached: number;
  seconds: number;
  /** What drew it, where that is the processor: no graphics card could be used, and it took many times longer. */
  processor?: string;
  /** The sound's loudness as written, after the composition's master (docs/decisions/media.md#loudness); a warning when
   * its true peak passes 0 dBTP (it clips once decoded). Left out of a video with no sound. */
  sound?: SoundReport;
  /** files its `<Html>` pages name that the project does not have: it is drawn without them */
  missing?: string[];
};
/** ops/sound-export.ts's SoundWritten: the sound file export_sound wrote, how, and its loudness. */
export type SoundWritten = {
  out: string;
  format: (typeof SOUND_FORMATS)[number];
  seconds: number;
  rate: number;
  kbps?: number;
  depth?: 16 | 24;
  sound?: SoundReport;
};
/** What the written file holds, as ffprobe reads it back. */
export type FileCheck =
  | { playable: false | null; error: string }
  | { playable: boolean; codec?: string; fps: number; frames?: number; seconds: number; bytes: number; audio: string | null; see: string };
/** One rendered video, as render answers it. */
export type RenderedVideo = VideoResult & { lang?: string; from: number; to: number; check: FileCheck; view?: DeliveredView };

/** ops/export-run.ts's Unfinished: a video render that was cut off, and how much of it is made. */
export type UnfinishedExport = {
  id: string;
  /** the video it was making */
  out: string;
  composition: string;
  /** what render was asked for: the same again goes on with it */
  input: unknown;
  started: string;
  /** frames made, of how many */
  done: number;
  total: number;
  bytes: number;
};

export type RenderResults = {
  unfinished_exports: UnfinishedExport[];
  render: NotedJob | RenderedVideo | RenderedVideo[];
  export_sound: SoundWritten & { from: number; to: number };
  jobs: Job[] | NotedJob;
  cancel: Job;
};
