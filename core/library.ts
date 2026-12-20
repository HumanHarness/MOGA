import type { FeedbackTime, Target } from './feedback-targets.ts';
import type { Label } from './labels.ts';
import type { Attempt, CloseReason, FeedbackVersion, NoteReply, Who } from './types.ts';

/**
 * The licences a package may carry (SPDX ids): open ones only, so anything on the Hub is free to install, copy and
 * change, inside MOGA or outside it (docs/decisions/hub.md#licences). Non-commercial, no-derivatives and "all rights
 * reserved" are refused; a copyleft one is allowed and said on its registry item.
 */
export const LICENSES = [
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  '0BSD',
  'Unlicense',
  'CC0-1.0',
  'CC-BY-4.0',
  'CC-BY-SA-4.0',
  'MPL-2.0',
  'OFL-1.1',
  'LGPL-3.0-or-later',
  'GPL-3.0-or-later',
] as const;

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

/** url: the Git remote it was cloned from (into the MOGA home), when it came from one. */
export type Codebase = { name: string; path: string; url?: string };
/** What a codebase holds, for a person and for the agent: how many files, and the ones that carry the look. */
export type CodebaseSummary = Codebase & { missing?: boolean; branch?: string; files: number; tokens: string[]; components: number; styles: number };

export type SiteStyle = {
  description: string;
  colors: { color: string; share: number; as: 'background' | 'text' | 'border' }[];
  /** The :root custom properties as the page computes them in light, and (darkVars) in dark. */
  vars: Record<string, string>;
  darkVars?: Record<string, string>;
  fonts: { family: string; share: number }[];
  radii: { radius: string; count: number }[];
  headings: string[];
  buttons: string[];
};
/** A part of the page as its own picture (the hero, a feature band, the pricing, the footer): what it says, where it starts on the page and its size. */
export type SiteSection = { shot: string; heading: string; text: string; y: number; w: number; h: number };
/**
 * A part of the page as the page itself: html is the /sites/<name>/html/… file of it with every style written on
 * (an "html" layer shows it), and its elements the pieces inside it frozen the same way (the header, headings,
 * buttons, inputs, cards, logos), at x, y within the part.
 */
export type SitePart = {
  heading: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  html: string;
  elements: { kind: string; text: string; x: number; y: number; w: number; h: number; html: string }[];
};
export type SiteCapture = {
  url: string;
  title: string;
  shots: Record<string, string>;
  style: SiteStyle;
  sections?: SiteSection[];
  full?: { w: number; h: number };
  parts?: SitePart[];
  /** /sites/<name>/fonts.css: the @font-face rules of the fonts the page uses, their files kept beside it. */
  fonts?: string;
};
export type Site = SiteCapture & { name: string; captured: string };

/** file: anything else kept as it is, such as a 3D model and its textures, which a code layer loads from /media/. */
export type MediaKind = 'video' | 'image' | 'audio' | 'subtitle' | 'lut' | 'file';

/** Where a missing file is used: a composition (with the ids of its elements that show it) or an asset. */
export type MissingUse = { composition: string; elements: string[] } | { asset: string };
export type MissingFile = {
  /** How elements name it: "media:<id>", or the path an old document still names it by. */
  src: string;
  id?: string;
  /** Where it was: media/… in the project, or the absolute path of a linked video. */
  path: string;
  name: string;
  kind: MediaKind;
  /** Its size when it was brought in (0 when not known). */
  bytes: number;
  /** A video linked where it was on disk, never copied. */
  linked?: true;
  /** Where it can be downloaded again from: the MOGA Hub package it came in (or the project was opened from). */
  from?: { package: string; version: string };
  uses: MissingUse[];
};

export type Relinked = { src: string; id: string; path: string; name: string; also: { src: string; id: string; path: string }[] };

export type MediaPhase = 'ready' | 'coming' | 'downloading' | 'failed' | 'elsewhere' | 'missing';
/** Why a file's bytes are only on another device, as its entry says. */
export type Elsewhere = 'over-quota' | 'kept' | 'paused' | 'locked';
export type MediaPreview = 'plays' | 'waits' | 'none';
export type MediaState = {
  path: string;
  kind: 'video' | 'audio' | 'image';
  phase: MediaPhase;
  /** bytes: the file's size, or what it will be (0 when not known) */
  size: number;
  /** while downloading, the bytes in so far */
  received?: number;
  /** coming from another device (live sync): its bytes up to the Hub so far, and that device's name */
  uploading?: { done: number; from?: string };
  /** left in the cloud by live sync until played (the web version): fetch_media with its path brings it */
  cloud?: true;
  /** its bytes are only on another device, and why (its entry says so): elsewhere; or, on that device, why they
   * are not going up (ready, with the file here) */
  only?: { from: string; why: Elsewhere; need?: number };
  error?: string;
  preview: MediaPreview;
};

/** queued: waiting for a connection (a more urgent download is open, download.ts priority); it keeps what it has. */
export type DownloadStatus = 'queued' | 'downloading' | 'retrying' | 'checking' | 'done' | 'failed' | 'cancelled';
export type Download = {
  id: string;
  url: string;
  /** what is downloaded, for a person: a package's name */
  label: string;
  /** the project it is for (its folder), so a window shows only its own */
  project?: string;
  status: DownloadStatus;
  /** Orders progress events and list snapshots of this download. */
  revision?: number;
  received: number;
  /** null until the server says */
  total: number | null;
  /** 1 for the first try */
  attempt: number;
  /** bytes a second, over the last few seconds */
  rate: number;
  /** received when this call started: more than 0 when it continued an earlier one */
  resumedFrom: number;
  error?: string;
  started: string;
};

export type PendingMedia = Pick<MediaState, 'path' | 'kind' | 'size'>;
export type FetchedMedia = Pick<MediaState, 'path' | 'kind'> & { name: string };

/** id: what a message, a note or an element names it by (media:<id>), which holds when the file moves (list_media). */
/** colour: what it was recorded in when its file does not say (a colour interpretation's id or ocio:<space>,
 * interpret_media). detected: the camera interpretation its metadata named when it came in, whatever is chosen since. */
export type Media = { path: string; name: string; kind: Exclude<MediaKind, 'video'>; bytes: number; id?: string; colour?: string; detected?: string };

export type Reference = {
  /** media/ref.mov for a video in the project, an absolute path for a linked one: what marks and compare name it by. */
  path: string;
  name: string;
  duration: number;
  fps: number;
  width: number;
  height: number;
  bytes: number;
  /** What a message or a note names it by (media:<id>), which holds when the file moves (list_references). */
  id?: string;
  /** What it was recorded in when its file does not say: a colour interpretation's id or ocio:<space> (interpret_media). */
  colour?: string;
  /** The camera interpretation its metadata named when it came in, whatever is chosen since. */
  detected?: string;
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
  /** The judged frame, relative to the project; a note's frame as it was when written, its region boxed. */
  still?: string;
  /** A note on a stretch: its last frame as it was, beside still (its first). */
  stillEnd?: string;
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
  closeReason?: CloseReason;
  tags?: string[];
  resolution?: string;
  thread?: NoteReply[];
  review?: 'waiting' | 'accepted' | 'rejected';
  keep?: { path: string; rejected: unknown; accepted: unknown }[];
  anchor?: { offset: number; version: string; in?: string };
  opening?: FeedbackVersion;
  attempts?: Attempt[];
  /** A person's note kept for the batch they hand an agent at once (hand_feedback): agents see none of it until then. */
  held?: boolean;
  /** Handed to the built-in agent (into its chat): no agent outside MOGA sees it. */
  toChat?: boolean;
  /** What it is about, by path from its composition (docs/decisions/feedback.md#time-and-targets); none on a record from before. */
  targets?: Target[];
  /** Where it sits in time: following one of its targets, or fixed on its composition's clock. */
  time?: FeedbackTime;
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

/** A stretch of a video, a sound or a composition and what happens in it. Seconds on its own clock. */
export type Span = { from: number; to: number; text: string };
export type Description = {
  text: string;
  spans?: Span[];
  tags?: string[];
  /** Fingerprint of what was described: a different one now means it changed since. */
  of: string;
  at: string;
};

export type DescribeResult = { ref: string; description: Description } | { ref: string; removed: true };

// Source definitions are previewed and cited by import. The 0.x package and folder operations expect tags.
export const isSourceComponent = (r: { kind: string; name?: string }) => r.kind === 'component' && !!r.name?.endsWith('.tsx');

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
  /** A composition written in TSX: its file (compositions/<name>.tsx), opened in a TSX tab. */
  tsx?: string;
  /** A composition stored in its owner's document, at its time on the owner's clock. */
  inline?: { composition: string; parent: string; element: string; start: number };
  /** A media file live sync left in the cloud (the web version): listed, not on this device until played. */
  cloud?: true;
  /** What is said in it has been written down (transcribe). */
  transcript?: true;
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
