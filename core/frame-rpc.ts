// Frames the Studio shows as pictures: a composition's still, a reference video's frame, a component on its own, the
// cards cut from a still, and what a ref names opened in full. The inputs the operation registry and the Studio's Hono
// client share for still, reference_frame, preview_component, cut_still and lookup, and what each answers.
import { timeFields } from './timeline-rpc.ts';
import { renderFields } from './render-rpc.ts';
import type { RefBrief } from './change-review.ts';

/** A still kept as a cover: drawn again only once what the frame shows changes (ops/covers.ts). */
export const COVER = { type: 'boolean', description: 'A cover: kept, and drawn again only once what the frame shows changes' } as const;
/** The largest side of a card cut from a still (ops/still-cut.ts MAX_CUT; test/operation-rpc.types.ts keeps them one). */
export const MAX_CUT = 1024;
/** A cover shrunk to a card's width, as a WebP (ops/covers.ts COVER_WIDTHS; test/frame-rpc.types.ts keeps them one). */
export const COVER_WIDTH = {
  type: 'integer',
  enum: [320, 640],
  description: 'With cover: the cover shrunk to this many pixels wide, as a WebP (a card shows it); without, the whole frame as a PNG',
} as const;

const { composition, asset, reference, t, time } = timeFields;

export const frameInputs = {
  still: {
    type: 'object',
    required: ['t'],
    properties: {
      composition,
      asset,
      t: { type: 'array', items: time, minItems: 1 },
      theme: renderFields.theme,
      lang: renderFields.lang,
      cover: COVER,
      width: COVER_WIDTH,
    },
  },
  reference_frame: {
    type: 'object',
    properties: {
      reference,
      example: { type: 'string', description: 'A mark on a reference: use its time and region' },
      t,
      region: {
        type: 'object',
        description: 'A box on the frame, in its own pixels',
        required: ['x', 'y', 'w', 'h'],
        properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number', exclusiveMinimum: 0 }, h: { type: 'number', exclusiveMinimum: 0 } },
      },
      crop: { type: 'boolean', default: false, description: 'Return only the region' },
    },
  },
  preview_component: {
    type: 'object',
    required: ['tag'],
    properties: {
      tag: { type: 'string' },
      attrs: { type: 'object', description: 'Props, as an element sets them' },
      anim: { type: 'array', items: { type: 'object' }, description: "Keyframes, as an element's anim[]" },
      dur: { type: 'number', exclusiveMinimum: 0, maximum: 30, description: 'Seconds (default: its x-moga-preview dur, else 2)' },
      frames: { type: 'integer', minimum: 1, maximum: 12, default: 6 },
      w: { type: 'number', minimum: 16, maximum: 1920, description: 'Its box (default: its x-moga-preview w, else the whole frame)' },
      h: { type: 'number', minimum: 16, maximum: 1080, description: 'Its box (default: its x-moga-preview h, else the whole frame)' },
      theme: { enum: ['light', 'dark', 'both'], default: 'both' },
      trim: {
        type: 'boolean',
        description: 'Cut each frame to what it draws (the same 16:9 box for every frame of a theme, with a margin), so a small component fills a card',
      },
    },
  },
  cut_still: {
    type: 'object',
    required: ['file', 'cuts'],
    properties: {
      file: { type: 'string', description: 'A still, as still returned it: out/…png' },
      of: {
        type: 'number',
        exclusiveMinimum: 0,
        description: "The width of the frame the cuts are measured in (the composition's; a still may be drawn smaller). Default: the still's own.",
      },
      cuts: {
        type: 'array',
        minItems: 1,
        maxItems: 64,
        items: {
          type: 'object',
          required: ['x', 'y', 'w', 'h', 'width', 'height'],
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
            w: { type: 'number', exclusiveMinimum: 0 },
            h: { type: 'number', exclusiveMinimum: 0 },
            width: { type: 'integer', minimum: 1, maximum: MAX_CUT },
            height: { type: 'integer', minimum: 1, maximum: MAX_CUT },
          },
        },
      },
    },
  },
  lookup: {
    type: 'object',
    required: ['ref'],
    properties: {
      ref: {
        anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 10 }],
        description:
          'rule:layout/collision, rule:taste/<id>, rule:project/<id>, taste, feedback:<id>, commit:<id>, asset:<name>, composition:<name>, template:<name>, reference:<path>, media:<id or path>, skill:<name>, token:<id>, component:<tag>, site:<name>, codebase:<name>',
      },
    },
  },
} as const;

/** One frame drawn as a PNG under out/. */
export type Still = {
  frame: number;
  t: number;
  file: string;
  /** the characters it drew as boxes, which no face it was given has: add a font that has them */
  noGlyph?: string;
};
/** A box on a frame, in its own pixels. */
export type Region = { x: number; y: number; w: number; h: number };
/** What a ref names, in brief and in full. */
export type OpenedRef = RefBrief & { detail: unknown };

export type FrameResults = {
  still: Still[];
  reference_frame: { reference: string; t: number; region?: Region; file: string };
  preview_component: { tag: string; sheets: Record<string, string>; frames: (Still & { theme: string })[]; errors: string[] };
  cut_still: { file: string }[];
  lookup: OpenedRef | OpenedRef[];
};
