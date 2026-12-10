import type { Label } from './labels.ts';
import type { Attempt, NoteReply, Who } from './types.ts';

export const KINDS = [
  'composition',
  'asset',
  'component',
  'reference',
  'media',
  'codebase',
  'code',
  'site',
  'document',
  'token',
  'template',
  'skill',
  'rule',
  'example',
] as const;
export type Kind = (typeof KINDS)[number];

export const SORTS = ['default', 'name', 'duration', 'created', 'modified'] as const;
export type Sort = (typeof SORTS)[number];
export type Order = 'asc' | 'desc';

/** browse's sort and order, as its input schema says them. */
export const SORT_INPUT = {
  sort: {
    enum: [...SORTS],
    default: 'default',
    description:
      'default: kind by kind, as the project keeps them; name; duration (a composition, video or sound); created; modified (when its file last changed). Items without that value go last.',
  },
  order: {
    enum: ['asc', 'desc'],
    description: 'asc or desc; name is A→Z, duration shortest first and times newest first unless said',
  },
} as const;

export type MediaKind = 'video' | 'image' | 'audio' | 'subtitle' | 'lut';
export type Media = { path: string; name: string; kind: Exclude<MediaKind, 'video'>; bytes: number };

export type Reference = {
  /** media/ref.mov for a video in the project, an absolute path for a linked one: what marks and compare name it by. */
  path: string;
  name: string;
  duration: number;
  fps: number;
  width: number;
  height: number;
  bytes: number;
};

export type Verdict = 'good' | 'bad';
/** What a judgement is about, from the whole video down to one element. */
/** layer: one element, which may be a nested composition (judged whole). */
export type Scope = 'composition' | 'range' | 'frame' | 'track' | 'layer' | 'asset' | 'reference';
/** A circled part of the frame, in composition pixels (1920 × 1080 for 1080p), or a reference video's own pixels. */
export type Region = { x: number; y: number; w: number; h: number };

export type Example = {
  id: string;
  /** Good or bad; a plain comment has none. */
  verdict?: Verdict;
  scope: Scope;
  composition?: string;
  /** A comment on a library item that is not a composition, as kind:name (ops/note-on.ts). */
  on?: string;
  asset?: string;
  /** A reference video's path in the project (media/ref.mov); with from/to, t and region: which part of it. */
  reference?: string;
  /** A track is every layer of a composition that shows the same asset (or the same inline layer id). */
  track?: string;
  layer?: string;
  t?: number;
  from?: number;
  to?: number;
  region?: Region;
  /** A layer judged over part of its time: from/to on the element's own clock (0 is where it starts). */
  local?: { from: number; to: number };
  /** Layers inside the region when it was drawn. */
  layers?: string[];
  note: string;
  /** The @names in the note: people, agents or skills it is addressed to. */
  mentions?: string[];
  /** The vaguer note or example this one makes precise (an agent naming the asset a person meant). */
  refines?: string;
  /** The change (commit) it is about: feedback written on a step of the history. */
  about?: string;
  author: string;
  /** Who wrote it, exactly (core/types.ts Who). */
  by?: Who;
  createdAt: string;
  /** The judged frame, relative to the project. */
  still?: string;
  /**
   * A mark on a stretch (good or bad) keeps the stretch as it looked then: a small MP4 and a strip of frames, relative
   * to the project. They outlive fixes and deleted sources, so a bad case can still be watched as the draft it was.
   */
  clip?: string;
  strip?: string;
  /** Exactly what was judged, as it was then: only a mark has one (a comment points at the live document). */
  snapshot?: unknown;
  /** Fingerprint of the judged element (an element, a nested composition, a track or an asset), used to catch it coming back. */
  hash?: string;
  /** Bad: the rule that now catches it, and the reason it does. */
  guard?: { rule: string; how?: string };
  /** Where it sits as one path (addressOf), added when listed. */
  address?: string;
  /** Good: what it became. */
  promoted?: { asset?: string; template?: string };
  // ---- as a review note (a comment): see Note in core/types.ts
  /** Open: something to do about it; resolved: done (a mark without one: a bad one is open until a rule guards it). */
  status?: 'open' | 'resolved';
  resolution?: string;
  thread?: NoteReply[];
  review?: 'waiting' | 'accepted' | 'rejected';
  keep?: { path: string; rejected: unknown; accepted: unknown }[];
  anchor?: { offset: number; version: string; in?: string };
  attempts?: Attempt[];
  /** A person's note kept for the batch they hand an agent at once (hand_feedback): agents see none of it until then. */
  held?: boolean;
  /** Handed to the built-in agent (into its chat): no agent outside MOGA sees it. */
  toChat?: boolean;
};

export type JudgedExample = Example & { verdict: Verdict };
export type ListedExample = Example & { address: string; gone?: true };
export type ExampleSummary = Omit<ListedExample, 'snapshot'>;

export type TemplateKind = 'clip' | 'track' | 'composition';
export type TemplateSummary = {
  name: string;
  kind: TemplateKind;
  description: string;
  from?: string;
  duration: number;
};

export type LibraryRow = {
  label?: Label;
  icon?: string;
  described?: string;
  placeholder?: string;
  created?: number;
  modified?: number;
  kind: Kind;
  name: string;
  title: string;
  detail: string;
  folder: string;
  tags: string[];
  good?: number;
  bad?: number;
  verdict?: 'good' | 'bad';
  /** A composition's or a video's length in seconds (its thumbnail is a frame from it). */
  duration?: number;
  /** A composition stored in its owner's document, at its time on the owner's clock. */
  inline?: { composition: string; parent: string; element: string; start: number };
  /** A media file live sync left in the cloud (the web version): listed, not on this device until played. */
  cloud?: true;
  /** What kind of 素材 it is: code that moves (motion), or imported media. */
  media?: 'motion' | MediaKind | 'code' | 'web';
  /** A file or folder in a codebase (kind code): what it is for, and whether it is a folder. */
  role?: string;
  isFolder?: boolean;
  still?: string;
  clip?: string;
  gone?: boolean;
  /** A file elements show that is not there (missing_media): how they name it, whether refetch_media can download
   * it again, and how many compositions and assets use it. */
  missing?: { src: string; refetch: boolean; uses: number };
  /** In another project (scope all): import_item copies it here. */
  project?: { id: string; name: string };
  /** A copy taken from another project. */
  from?: { project: string; projectName?: string; name: string; version?: string };
  /** Other projects that copied it. */
  usedBy?: { project: string; projectName: string; as: string }[];
  /** A colour token's light and dark. */
  swatches?: string[];
  /** A token's type and its value as written. */
  type?: string;
  value?: string;
};

export type LibraryListing = {
  folder: string;
  folders: { path: string; name: string; items: number }[];
  items: LibraryRow[];
  counts: Record<Kind, number>;
  tags: { tag: string; count: number }[];
};
