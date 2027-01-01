// Feedback, one record for all of it (library/examples/<id>.json, library.ts Example): a person's comment or a good
// or bad mark. Read as review notes (core/types.ts Note) by what works on notes: the trail, verification, the
// conversation. A note's text is the record's `note`; its time is `t` (or from..to).
import { isMark, Library, type Example } from './library.ts';
import * as history from './history.ts';
import type { Project } from './project.ts';
import type { Note, Who } from '../core/types.ts';
import { feedbackShape, type Look } from '../core/feedback-targets.ts';
export { keysTags, nodePaths, nodesAttr, type Keys } from '../core/feedback-targets.ts';
import { placeFeedback, type World } from '../core/feedback-place.ts';
import fs from 'node:fs';
import path from 'node:path';
import { tsxReader } from '../core/tsx-reader.ts';
import type { TsxTree } from '../core/tsx-tree.ts';
import { tsxWorld } from '../core/tsx-world.ts';

/** A TSX composition as feedback finds its elements in it, or undefined when `composition` is not one. */
function tsxIn(p: Project, composition: string) {
  const read = (rel: string): TsxTree | undefined => {
    const f = path.join(p.dir, rel);
    if (!fs.existsSync(f)) return undefined;
    // a composition, or a component it draws: one that does not parse is not there
    try {
      return tsxReader().tree(fs.readFileSync(f, 'utf8'));
    } catch {
      return undefined;
    }
  };
  return tsxWorld(read, `compositions/${composition}.tsx`);
}

/** Open: something to do about it. A mark said nothing of it: a bad one is open until a rule guards it. */
export const statusOf = (e: Example): 'open' | 'resolved' => e.status ?? (e.verdict === 'bad' && !e.guard ? 'open' : 'resolved');

// A fix still waiting for approval has no close reason. A closure from before reasons meant resolved.
export const reasonOf = (e: Example) => (statusOf(e) === 'resolved' && e.review !== 'waiting' ? (e.closeReason ?? 'resolved') : undefined);

/** A feedback record as a review note; `look` lets a record from before name a track's elements and their clocks. */
export function asNote(e: Example, look?: Look): Note & { mark?: boolean } {
  const t = e.t ?? e.from ?? 0;
  return {
    ...(e.on ? {} : feedbackShape(e, look)),
    id: e.id,
    t,
    ...(e.to !== undefined && e.to > t ? { to: e.to } : {}),
    text: e.note,
    author: e.author,
    ...(e.on ? { on: e.on } : {}),
    ...(e.by ? { by: e.by } : {}),
    status: statusOf(e),
    ...(reasonOf(e) ? { closeReason: reasonOf(e) } : {}),
    ...(e.tags?.length ? { tags: e.tags } : {}),
    ...(e.resolution ? { resolution: e.resolution } : {}),
    ...(e.layer ? { layer: e.layer } : {}),
    ...(e.layers?.length ? { layers: e.layers } : {}),
    ...(e.track ? { track: e.track } : {}),
    ...(e.region ? { region: e.region } : {}),
    ...(e.inPage?.length ? { inPage: e.inPage } : {}),
    ...(e.still ? { frames: [e.still, ...(e.stillEnd ? [e.stillEnd] : [])] } : {}),
    ...(e.verdict ? { verdict: e.verdict } : {}),
    ...(e.mentions?.length ? { mentions: e.mentions } : {}),
    ...(e.refines ? { refines: e.refines } : {}),
    ...(e.about ? { about: e.about } : {}),
    ...(e.thread ? { thread: e.thread } : {}),
    ...(e.review ? { review: e.review } : {}),
    ...(e.keep ? { keep: e.keep } : {}),
    ...(e.anchor ? { anchor: e.anchor } : {}),
    ...(e.attempts?.length ? { attempts: e.attempts } : {}),
    ...(e.held ? { held: true } : {}),
    ...(e.toChat ? { toChat: true } : {}),
    ...(isMark(e) ? { mark: true } : {}),
  };
}

/** Who reads feedback: the person (all of it), the built-in agent (none the person still holds), or an agent outside
 * MOGA over MCP or the CLI (nor what the person handed the built-in one). */
export type NoteReader = 'person' | 'chat' | 'outside';
export const readerKind = (w: Who): NoteReader => (w.kind !== 'agent' ? 'person' : w.chat ? 'chat' : 'outside');
export const hiddenFrom = (e: Example, r: NoteReader) => r !== 'person' && (!!e.held || (r === 'outside' && !!e.toChat));

/** The records a reader may see: every operation an agent calls reads feedback by this or exampleFor, never by Library
 * alone, so none answers one the person still holds. */
export const examplesFor = (p: Project, r: NoteReader, f: Parameters<Library['examples']>[0] = {}) =>
  new Library(p).examples(f).filter((e) => !hiddenFrom(e, r));
/** One record by its id; one hidden from this reader is not there. */
export function exampleFor(p: Project, r: NoteReader, id: string): Example {
  const e = new Library(p).example(id);
  if (hiddenFrom(e, r)) throw new Error(`example ${id} not found`);
  return e;
}

/** Every piece of feedback on a composition, as notes, oldest first, as `reader` may see them (hiddenFrom). */
export function notesOf(p: Project, composition: string, reader: NoteReader = 'person'): (Note & { mark?: boolean })[] {
  const look = lookIn(p, composition);
  const world = worldIn(p, composition);
  return examplesFor(p, reader, { composition, all: true })
    .filter((e) => e.scope !== 'asset' && e.scope !== 'reference')
    .map((e) => placed(asNote(e, look), world));
}

/** How many comments on each composition are open. Said by the records alone: no composition is read or compiled for it. */
export function openNotes(p: Project, reader: NoteReader = 'person'): Map<string, number> {
  const open = new Map<string, number>();
  for (const e of examplesFor(p, reader, { all: true }))
    if (e.composition && e.scope !== 'asset' && e.scope !== 'reference' && !isMark(e) && statusOf(e) === 'open')
      open.set(e.composition, (open.get(e.composition) ?? 0) + 1);
  return open;
}

/** A note with where it is now (core/feedback-place.ts). */
export function placed<N extends Note>(n: N, w: World): N {
  if (!n.targets || !n.time) return n;
  return { ...n, placed: placeFeedback(n as N & Required<Pick<Note, 'targets' | 'time'>>, { t: n.t, ...(n.to !== undefined ? { to: n.to } : {}) }, w) };
}

/** What a record from before needs from its composition to be read as targets: a track's elements, each one's clock. */
export function lookIn(p: Project, composition: string): Look {
  const tsx = tsxIn(p, composition);
  return { track: () => [], clockStart: (id) => tsx?.element(id)?.clockStart, kind: (id) => tsx?.element(id)?.kind };
}

/** The composition as it is now, for placing its feedback (core/feedback-place.ts): gone when it is not there. An
 * element inside a composition element (`intro/hero`) is placed on the home's clock through it. */
export function worldIn(p: Project, composition: string): World {
  const tsx = tsxIn(p, composition);
  return tsx ? { home: true, ...tsx } : { home: false, duration: 0, near: 0, element: () => undefined };
}

/** Every comment on a library item that is not a composition (kind:name, ops/note-on.ts), oldest first. */
export function notesOn(p: Project, on: string, reader: NoteReader = 'person'): (Note & { mark?: boolean })[] {
  return examplesFor(p, reader, { on, all: true }).map((e) => asNote(e));
}

/** Stable references the person inserted in the comment, alongside its display text. */
export function mentionAttrs(mentions?: string[]): string {
  if (!mentions?.length) return '';
  const ids = mentions.join(', ').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return ` mentions="${ids}"`;
}

/** A comment on a library item quoted to the agent: the item, where on it (its own clock and pixels), who and its words. */
export function noteOnTag(p: Project, on: string, id: string): string {
  const n = notesOn(p, on).find((x) => x.id === id);
  const at = on.replace(/"/g, "'");
  if (!n) return `<note id="${id}" on="${at}"/>`;
  const ranged = n.to !== undefined && n.to > n.t;
  const r = n.region;
  const where = `${n.t || ranged ? ` t="${n.t}"` : ''}${ranged ? ` to="${n.to}"` : ''}${r ? ` region="x ${Math.round(r.x)}, y ${Math.round(r.y)}, w ${Math.round(r.w)}, h ${Math.round(r.h)} (its own pixels)"` : ''}`;
  return `<note id="${n.id}" on="${at}"${where}${mentionAttrs(n.mentions)} author="${n.author}" status="${n.status}">${n.text}</note>`;
}

/** What a piece of feedback is said on: a composition, or another library item (`on`, kind:name). */
export type NoteSubject = { composition?: string; on?: string };
const subjectWords = (s: NoteSubject) => s.composition ?? s.on ?? '';

/** One piece of feedback on a composition (or on a library item), changed in place by `fn` and saved. */
export function onFeedback(p: Project, at: string | NoteSubject, id: string, fn: (e: Example) => void): Note {
  const s: NoteSubject = typeof at === 'string' ? { composition: at } : at;
  const lib = new Library(p);
  let e: Example;
  try {
    e = lib.example(id);
  } catch {
    throw new Error(`note ${id} not found`);
  }
  if (s.on ? e.on !== s.on : e.composition !== s.composition) throw new Error(`note ${id} not found in ${subjectWords(s)}`);
  fn(e);
  lib.save(e);
  return asNote(e);
}

/**
 * Marked resolved: the last kept change it had is its fix (the attempt says so, and its message is the resolution, unless
 * one was written). A mark with no kept change archives nothing.
 */
export function fixOf(e: Example): Partial<Example> {
  const a = e.attempts?.findLast((x) => x.outcome === 'accepted');
  if (!a) return {};
  for (const x of e.attempts!) delete x.fixed;
  a.fixed = true;
  return e.resolution ? {} : { resolution: a.message };
}

/** The fields of a file changed since a version, by their history paths; none when that version is not kept. */
function changesOf(p: Project, file: string): (version: string) => string[] {
  const since = new Map<string, string[]>();
  return (v) => {
    if (!since.has(v))
      try {
        since.set(
          v,
          history.diff(p, v, undefined, file).files.flatMap((f) => f.changes.map((x) => x.path).filter((x) => !x.startsWith('/notes'))),
        );
      } catch {
        since.set(v, []);
      }
    return since.get(v)!;
  };
}

/** placeNotes for a TSX composition, from where its feedback was already placed (`placed`). */
export function placeTsxNotes(p: Project, composition: string, notes: Note[]) {
  const changedSince = changesOf(p, `compositions/${composition}.tsx`);
  return notes.map((n) => {
    if (!n.placed || !n.anchor) return n;
    if (n.placed.targets.length && n.placed.targets.every((x) => x.gone)) return { ...n, lost: true };
    const { t, to } = n.placed;
    // an element is /children/<id> in the file's tree, at any depth
    const under = n.layer ? `/children/${n.layer.split('/').at(-1)}/` : '/';
    // moving it in the cut is not a change to what the note is about
    const moved = [`${under}attrs/start`, `${under}attrs/duration`];
    const from = n.thread?.findLast((r) => r.commit)?.commit ?? n.anchor.version;
    const changed = changedSince(from).filter((x) => `${x}/`.includes(under) && !moved.some((m) => x.endsWith(m))).length;
    return { ...n, t, ...(to !== undefined ? { to } : {}), ...(changed ? { changed } : {}) };
  });
}
