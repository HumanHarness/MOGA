import type { NearBox } from './near.ts';
import type { Time } from './types.ts';

export const timeFields = {
  /** near and max: the elements drawn nearest to some others on a frame (elements_at, timeline). */
  near: {
    near: {
      type: 'array',
      items: { type: 'string' },
      minItems: 1,
      description:
        'Element ids: answer instead the other elements drawn nearest to them on that frame, nearest first, each with gap (edge to edge, composition pixels; 0 overlaps or touches). Not with to.',
    },
    max: { type: 'integer', minimum: 1, maximum: 50, description: 'With near: how many at most (default 8)' },
  },
  composition: { type: 'string', description: 'Composition name (file in compositions/ without .json)' },
  asset: { type: 'string', description: 'Asset name (file in assets/ without .json)' },
  reference: { type: 'string', description: 'A reference video: its path in the project, e.g. media/ref.mov (search kind reference)' },
  time: {
    type: ['number', 'string'],
    minimum: 0,
    pattern: '^\\s*\\d+(\\.\\d+)?\\s*[fbs]?\\s*$',
    description: 'Seconds (2.5), frames ("75f") or beats ("4b", needs meta.bpm). Snapped to a whole frame.',
  },
} as const;

export const elementsAtInput = {
  type: 'object',
  required: ['t'],
  properties: {
    composition: timeFields.composition,
    asset: timeFields.asset,
    t: { anyOf: [timeFields.time, { type: 'array', items: timeFields.time, minItems: 1, maxItems: 20 }] },
    to: { ...timeFields.time, description: 'End of a stretch from t (seconds, "80f" or "4b"): what is on screen at any time in it' },
    region: {
      type: 'object',
      required: ['x', 'y', 'w', 'h'],
      properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } },
      description: 'Only elements overlapping this rectangle, in composition pixels',
    },
    ...timeFields.near,
  },
} as const;

type VisibleElement = {
  element: string;
  name?: string;
  in?: string;
  box: NearBox;
  asset: string | null;
  good: string[];
  bad: string[];
};

export type VisibleFrame = {
  t: number;
  frame: number;
  compositions: string[];
  elements: (VisibleElement & { gap?: number })[];
};
export type VisibleStretch = {
  from: number;
  to: number;
  compositions: string[];
  elements: (VisibleElement & { from: number; to: number; boxTo?: NearBox })[];
};

export type FrameTime = { t: Time; to?: never };
export type FrameTimes = { t: Time[]; to?: never };
export type TimeStretch = { t: Time; to: Time; near?: never };
