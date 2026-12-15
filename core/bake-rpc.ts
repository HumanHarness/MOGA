// Baking the preview: the inputs the operation registry and the Studio's Hono client share for bake_status and bake, and
// what each answers. The engine bakes a TSX composition's frames (ops/registry/bake.ts); the DOM stage's settings below
// (motion, scale, previewScale, group, framePreview and the frame preview's playhead, live, frame and expectedSegment)
// are still taken from the Studio's DOM stage, whose seconds no longer bake, until that stage goes (1.0).
import { timeFields } from './timeline-rpc.ts';
import { renderFields } from './render-rpc.ts';
import { BAKE_SCALES, PREVIEW_SCALES } from './bake-scale.ts';
import type { PreviewFrames } from './preview-frames.ts';

const previewSettings = {
  framePreview: { type: 'boolean', description: 'Request independent lossless frames on a supported macOS engine. False selects video segments.' },
  composition: timeFields.composition,
  keys: {
    type: 'boolean',
    description:
      "Include the segment keys of completed seconds, for matching decoder reports, and every second's key as `segments`, which the stage plays baked seconds by.",
  },
  theme: renderFields.theme,
  lang: renderFields.lang,
  group: { type: 'string', description: 'An inline composition open in its own Studio tab, in its local view.' },
  motion: {
    type: 'string',
    enum: ['full', 'fast', 'off'],
    description: 'Motion blur as the preview draws it (full by default; fast leaves whole-frame layers unstreaked; off draws none).',
  },
  scale: {
    type: 'number',
    enum: [...BAKE_SCALES],
    description: "The size to bake at, a share of the composition's: 1, or smaller for a preview shown smaller or drawn at a lower preview resolution.",
  },
  previewScale: {
    type: 'number',
    enum: Object.values(PREVIEW_SCALES),
    description: "The preview resolution used by a code layer's drawing buffers (1 by default).",
  },
} as const;

export const bakeInputs = {
  bake_status: {
    type: 'object',
    required: ['composition'],
    properties: previewSettings,
  },
  bake: {
    type: 'object',
    required: ['composition'],
    properties: {
      ...previewSettings,
      frame: { type: 'integer', minimum: 0, description: 'Capture only this frame of an experimental lossless desktop preview.' },
      expectedSegment: { type: 'string', description: 'Only capture while this part of the preview still matches this key.' },
      playhead: {
        type: 'number',
        minimum: 0,
        description:
          "Where the preview's playhead is, in seconds, for an experimental lossless desktop preview: past the disk budget, frames farthest from it go first, and none nearer than the second being baked.",
      },
      seconds: {
        type: 'array',
        items: { type: 'integer', minimum: 0 },
        description: 'Which seconds (0 is the first)',
      },
      live: {
        type: 'array',
        items: { type: 'integer', minimum: 0 },
        description:
          'Seconds the experimental lossless desktop preview was seen playing live in time: past the disk budget their frames go first, before any farther from the playhead.',
      },
      fresh: {
        type: 'boolean',
        description: 'Bake again even the seconds already baked as the composition is now (for measuring how long baking takes).',
      },
      keep: {
        type: 'number',
        minimum: 0.25,
        maximum: 1024,
        description: 'GiB of disk out/baked/engine/ may hold (2 by default); past it the frames written longest ago are removed.',
      },
      request: { type: 'string', maxLength: 128, description: 'An optional identifier echoed in progress events for this call.' },
    },
  },
} as const;

/** Where an inline composition's local view starts and ends, in seconds. */
export type BakeSpan = { from: number; to: number };
/** The seconds a composition has and those baked as it is now; on the macOS lossless engine, each second's frames too. */
export type BakeStatus = {
  seconds: number;
  baked: number[];
  keys?: Record<number, string>;
  /** Every second's key, which the stage plays baked seconds by (runtime/baked.ts). */
  segments?: Record<number, string>;
  span?: BakeSpan;
  frameParts?: PreviewFrames[];
  /** With keys, each second's frame keys: the engine's baked frames, out/baked/engine/<key>.rgba.z. */
  frames?: Record<number, string[]>;
};
/** What one bake did: seconds asked for, newly baked, already baked and skipped (not opaque, or no longer current). */
export type Baked = {
  composition: string;
  seconds: number;
  baked: number;
  kept: number;
  skipped: number;
  keys?: Record<number, string>;
  pruned?: boolean;
  drawn?: number;
  reused?: number;
  encodes?: number;
  /** With keys, each second's frame keys (out/baked/engine/<key>.rgba.z). */
  frames?: Record<number, string[]>;
} & (
  | { theme: string; motion: string; scale: number; previewScale: number; ms: number; frameParts?: undefined; full?: undefined }
  | { frameParts: PreviewFrames[]; full?: boolean }
);

export type BakeResults = { bake_status: BakeStatus; bake: Baked };
