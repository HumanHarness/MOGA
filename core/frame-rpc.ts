// Frames the Studio shows as pictures: a composition's still, a reference video's frame, a component on its own, the
// cards cut from a still, and what a ref names opened in full. The inputs the operation registry and the Studio's Hono
// client share for still, reference_frame, cut_still and lookup, and what each answers.
import { timeFields } from './timeline-rpc.ts';
import { renderFields, viewField } from './render-rpc.ts';
import type { RefBrief } from './change-review.ts';
import type { DeliveredView } from './project-colour.ts';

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

const { composition, reference, t, time } = timeFields;

export const componentFields = {
  component: {
    type: 'string',
    minLength: 1,
    description: 'Exact from returned by search kind component, e.g. ../components/title.tsx or @moga/motion/title-card.tsx. A 0.x package uses its tag.',
  },
  theme: { type: 'string', enum: ['light', 'dark'], description: 'With component: the theme it is drawn in. A composition draws in its own' },
  attrs: { type: 'object', description: 'Standalone parameter values (numbers, strings or booleans for TSX). Omitted values use its defaults.' },
  dur: {
    type: 'number',
    minimum: 1 / 30,
    maximum: 30,
    description: 'Override the standalone duration in seconds. TSX uses meta.preview.duration and meta.preview.fps, defaulting to 2 seconds and 30 fps.',
  },
} as const;

export const frameInputs = {
  still: {
    type: 'object',
    required: ['t'],
    properties: {
      composition,
      ...componentFields,
      t: { type: 'array', items: time, minItems: 1 },
      lang: renderFields.lang,
      view: viewField,
      cover: COVER,
      width: COVER_WIDTH,
    },
  },
  export_frame: {
    type: 'object',
    required: ['composition'],
    properties: {
      composition,
      t: { ...time, default: 0, description: 'The frame to export: seconds (2.5), frames ("75f") or beats ("4b"). Default: the first frame.' },
      format: {
        enum: ['png', 'jpeg', 'webp'],
        default: 'png',
        description: 'png: lossless, keeps transparency; jpeg: smallest for photos, no transparency; webp: small, keeps transparency',
      },
      transparent: {
        type: 'boolean',
        default: false,
        description:
          'Leave out the composition\'s background and keep the alpha channel (png or webp). A composition whose background is "transparent" keeps its alpha in png and webp on its own',
      },
      quality: { type: 'integer', minimum: 1, maximum: 100, default: 92, description: 'jpeg and webp: 1 (smallest) to 100 (best)' },
      scale: { type: 'number', exclusiveMinimum: 0, maximum: 1, default: 1, description: "The picture's size against the composition's: 0.5 is half as wide" },
      lang: renderFields.lang,
      view: viewField,
      out: {
        type: 'string',
        description: "Where to write it (its extension the format's: .png, .jpg or .webp). Default: out/frames/<composition>-f<frame>.<ext>",
      },
      absolute_out: { type: 'boolean', description: 'Return the saved file’s absolute path in out (default: project-relative).' },
    },
  },
  reference_frame: {
    type: 'object',
    properties: {
      picture: { type: 'string', description: 'A picture under media/ instead of a video frame' },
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
          'rule:media/missing, rule:taste/<id>, rule:project/<id>, taste, feedback:<id>, commit:<id>, composition:<name>, reference:<path>, media:<id or path>, skill:<name>, token:<id>, component:<tag>, codebase:<name>',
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
  unsupportedGlyphs?: string[];
  /** files its `<Html>` pages name that the project does not have: it is drawn without them */
  missing?: string[];
};
/** A box on a frame, in its own pixels. */
export type Region = { x: number; y: number; w: number; h: number };
/** What a ref names, in brief and in full. */
export type OpenedRef = RefBrief & { detail: unknown };

/** A frame written as a picture file. */
export type ExportedFrame = {
  out: string;
  format: 'png' | 'jpeg' | 'webp';
  frame: number;
  t: number;
  width: number;
  height: number;
  bytes: number;
  /** whether the picture keeps an alpha channel */
  alpha: boolean;
  noGlyph?: string;
  unsupportedGlyphs?: string[];
  /** files its `<Html>` pages name that the project does not have: it is drawn without them */
  missing?: string[];
  /** the display and view it was written through */
  view?: DeliveredView;
};

export type FrameResults = {
  still: Still[];
  export_frame: ExportedFrame;
  reference_frame: { reference: string; t: number; region?: Region; file: string };
  cut_still: { file: string }[];
  lookup: OpenedRef | OpenedRef[];
};
