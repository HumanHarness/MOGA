import type { ElementParams } from './params.ts';
import type { NearBox } from './near.ts';
import type { Time, Origin, Layer, Note } from './types.ts';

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

export const timelineInput = {
  type: 'object',
  properties: {
    composition: timeFields.composition,
    asset: timeFields.asset,
    reference: timeFields.reference,
    media: { type: 'string', description: 'A sound under media/ (media/beat.mp3): its length and the comments on it' },
    t: { ...elementsAtInput.properties.t, description: 'A time, or a list of times: what is on screen then' },
    to: { ...timeFields.time, description: 'End of a stretch from t' },
    element: { type: 'string', description: 'Also read this element (or nested composition) in full' },
    paramsFor: {
      type: 'string',
      description:
        'Include editable values for the first direct elements of this inline composition (empty string: top level). Read an omitted element with element_params.',
    },
    region: elementsAtInput.properties.region,
    ...timeFields.near,
  },
} as const;

export type Scope = 'composition' | 'range' | 'frame' | 'scene' | 'track' | 'layer' | 'asset' | 'reference';
export type Example = {
  id: string;
  verdict?: 'good' | 'bad';
  scope: Scope;
  composition?: string;
  asset?: string;
  scene?: string;
  track?: string;
  layer?: string;
  t?: number;
  from?: number;
  to?: number;
  region?: NearBox;
  layers?: string[];
  /** A reference video's path, for a mark on one. */
  reference?: string;
  note: string;
  mentions?: string[];
  /** Where it sits as one path: teaser/endcard/logo, teaser@6.2s#x,y,w,h, asset:botCard, media/ref.mov@1.5s-3s. */
  address?: string;
  /** Marked handled (resolved) or open again by a person (set_note_status); unset: as its verdict says. */
  status?: 'open' | 'resolved';
  still?: string;
  /** The judged stretch as it looked then (a small MP4) and a strip of its frames; kept after fixes and deletes. */
  clip?: string;
  strip?: string;
  /** What it was judged on is gone (deleted, or a linked video moved); the clip and snapshot remain. */
  gone?: boolean;
  guard?: { rule: string; how?: string };
  promoted?: { asset?: string; template?: string };
  createdAt: string;
};
export type TimelineTrack = {
  track: string;
  asset: string | null;
  composition: string | null;
  type: string;
  /** A component element drawing one of the project's own components: its tag. */
  component?: string;
  /** A group (an inline composition): its own colour label and icon, as a hit has them. */
  group?: { label?: string; icon?: string };
  parts: { sound?: boolean; in: string; element: string; name?: string; start: number; end: number }[];
};

export type TimelineOverview = {
  /** Where this copy came from, when it was taken from another project. */
  from?: Origin | null;
  /** The composition this timeline is of, or null for an asset seen on its own. */
  composition: string | null;
  asset: string | null;
  reference?: string | null;
  /** A sound under media/ played on its own clock. */
  media?: string | null;
  duration: number;
  fps: number;
  width: number;
  height: number;
  camera?: boolean;
  rowParams?: Record<string, ElementParams>;
  elementOrder?: string[];
  sequenceTiming?: Record<string, string | null>;
  /** The compositions nested inline, with the label and icon each was given (ui/labels.ts). */
  compositions: {
    camera?: boolean;
    shared?: boolean;
    id: string;
    parent: string | null;
    start: number;
    end: number;
    transition: string;
    label?: string;
    icon?: string;
  }[];
  /** composition: the composition a nested layer shows (null for any other track). */
  tracks: TimelineTrack[];
  examples: Example[];
  notes: (Note & { unread?: number; lost?: boolean; changed?: number })[];
};

export type Placement = {
  center: number[];
  corners: { tl: number[]; tr: number[]; bl: number[]; br: number[] };
  place: string;
  margin: { left: number; right: number; top: number; bottom: number };
  placeTo?: string;
  centerTo?: number[];
};
type Placed<F extends VisibleFrame | VisibleStretch> = Omit<F, 'elements'> & { elements: (F['elements'][number] & Placement)[] };
export type PlacedFrame = Placed<VisibleFrame>;
export type PlacedStretch = Placed<VisibleStretch>;
type Size = { size: { width: number; height: number } };
export type ElementDetail<T> = Size & { at: T; element: { path: string; element: Layer } };
export type TimelineResult =
  | TimelineOverview
  | (Size & (PlacedFrame | PlacedStretch))
  | PlacedFrame[]
  | ElementDetail<PlacedFrame | PlacedFrame[] | PlacedStretch>;

type InspectionReply<Q, At> = (At extends unknown[] ? At : At & Size) | ('element' extends keyof Q ? ElementDetail<At> : never);

/** An empty element id requests the plain inspection. An element without a time uses its midpoint when compiled. */
export type TimelineReply<Q> = Q extends FrameTime
  ? InspectionReply<Q, PlacedFrame>
  : Q extends FrameTimes
    ? InspectionReply<Q, PlacedFrame[]>
    : Q extends TimeStretch
      ? InspectionReply<Q, PlacedStretch>
      : 't' extends keyof Q
        ? TimelineResult
        : 'element' extends keyof Q
          ? TimelineResult
          : TimelineOverview;
