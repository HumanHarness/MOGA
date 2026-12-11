import type { Attempt, Tuned } from './types.ts';

export const REF_KINDS = [
  'rule',
  'taste',
  'feedback',
  'commit',
  'composition',
  'asset',
  'template',
  'reference',
  'media',
  'skill',
  'token',
  'component',
  'site',
  'codebase',
  'document',
] as const;
export type RefKind = (typeof REF_KINDS)[number];
/** A ref in a few words: enough to show it as a chip, or to choose whether to open it. */
export type RefBrief = { ref: string; kind: RefKind; id: string; title: string; summary?: string; tags?: string[] };

export type Basis = RefBrief & { units: string[]; commits: string[]; gone?: true };
export type Changes = { from: string; to: string; units: Unit[]; basis?: Basis[] };
export type Conflict = { path: string; before?: unknown; after?: unknown; now?: unknown };
export type Play = { from: number; to: number; status: 'added' | 'removed' | 'changed' };

/** Where an element is on a version's timeline: shown from start to end, coming in at enter, landed at at; clear is when
 * the composition it is in has finished its transition in (before it, the frame is still the one going out). */
export type Place = { start: number; end: number; enter: number; at: number; clear?: number };
export type Unit = {
  /** Stable within a from..to range: c:<composition>/[<nested composition>/]<element>, c:<composition>, a:<asset>, f:<file>. */
  id: string;
  file: string;
  /** layer: an element (or a composition nested inline, which is one too). */
  kind: 'layer' | 'composition' | 'asset' | 'file';
  composition?: string;
  asset?: string;
  /** The nested composition the element is in (none: the composition itself). */
  scene?: string;
  /** The element's id. */
  layer?: string;
  /** Where the element is in the document (a JSON Pointer through ids). */
  path?: string;
  /** Added or removed by the change (a whole layer, scene, asset or file), or changed in place. */
  status: 'added' | 'removed' | 'changed';
  fields: Attempt['units'][number]['fields'];
  /**
   * What kind of change it is, which decides how to compare it: added (nothing before), removed (nothing after),
   * restyled (the same moment looks different: lay one over the other), retimed (it moved in time: play each side
   * from its own entrance), or both.
   */
  change: 'added' | 'removed' | 'restyled' | 'retimed' | 'both';
  /** Where it is in each version: the scene's span, when it comes in, and a moment it has landed. */
  before?: Place;
  after?: Place;
  /** Where it is on the timeline (seconds), in the version that shows it (after, or before for a removal). */
  start?: number;
  end?: number;
  /** A moment to look at it: where it has come in and settled. */
  at?: number;
  /** What the files hold now: what the change made (after), what was there before (before: taken back), or neither. */
  now: 'after' | 'before' | 'moved';
  decision?: 'accepted' | 'rolled_back';
  /** The feedback a person gave when taking it back: the note it became. */
  note?: string;
  /** An element that went from one nested composition to another (like a renamed file in a code diff): the one it was in. */
  was?: { scene: string };
  /** Where the film plays differently for it, on the clock both versions play on (ops/plays.ts); asked for with `plays`. */
  plays?: Play[];
  /** The feedback this element's change answers, as the agent named it. Keeping the change records an attempt on that feedback. */
  feedback?: FeedbackLink[];
  /** The fields a later edit changed again (now neither what the change made nor what was there before): taking the
   * element back skips them unless forced (rollback). */
  conflicts?: Conflict[];
};
/** A piece of feedback a change answers, with enough to show it beside the change. */
export type FeedbackLink = {
  id: string;
  text: string;
  status: 'open' | 'resolved';
  verdict?: 'good' | 'bad';
  author: string;
  /** The composition it was said on (where review_note marks it resolved). */
  composition?: string;
};

export type Batch = {
  from: string;
  to: string;
  at: string;
  /** Who: in a MOGA conversation (chat and turn), or an agent outside it (its program and surface). */
  by: { chat: string; message: string } | null;
  client?: string;
  surface?: string;
  /** Its commits and what each said it did, oldest first. */
  commits: string[];
  messages: string[];
  units: number;
  /** Units no one has decided on yet and still as the agent left them. */
  pending: Unit[];
};

export type Accepted = { decision: 'accepted'; units: string[]; tuned?: Tuned[]; answered?: string[]; waiting?: string[] };
export type RolledBack = {
  decision: 'rolled_back';
  units: string[];
  files: string[];
  skipped: string[];
  conflicts: (Conflict & { unit: string })[];
  notes: Record<string, string>;
  reopened?: string[];
};
