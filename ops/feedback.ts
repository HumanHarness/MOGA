// Feedback, one record for all of it (library/examples/<id>.json, library.ts Example): a person's comment, a model's
// finding, a good or bad mark. Read as review notes (core/types.ts Note) by what works on notes: the trail, the
// judge, verification, the conversation. A note's text is the record's `note`; its time is `t` (or from..to).
import { isMark, Library, type Example } from './library.ts';
import type { Project } from './project.ts';
import type { Note } from '../core/types.ts';

/** Open: something to do about it. A mark said nothing of it: a bad one is open until a rule guards it. */
export const statusOf = (e: Example): 'open' | 'resolved' => e.status ?? (e.verdict === 'bad' && !e.guard ? 'open' : 'resolved');

/** A feedback record as a review note. */
export function asNote(e: Example): Note & { mark?: boolean } {
  const t = e.t ?? e.from ?? 0;
  return {
    id: e.id,
    t,
    ...(e.to !== undefined && e.to > t ? { to: e.to } : {}),
    text: e.note,
    author: e.author,
    status: statusOf(e),
    ...(e.resolution ? { resolution: e.resolution } : {}),
    ...(e.scene ? { scene: e.scene } : {}),
    ...(e.layer ? { layer: e.layer } : {}),
    ...(e.verdict ? { verdict: e.verdict } : {}),
    ...(e.tags?.length ? { tags: e.tags } : {}),
    ...(e.refines ? { refines: e.refines } : {}),
    ...(e.about ? { about: e.about } : {}),
    ...(e.answer ? { answer: e.answer } : {}),
    ...(e.why ? { why: e.why } : {}),
    ...(e.thread ? { thread: e.thread } : {}),
    ...(e.review ? { review: e.review } : {}),
    ...(e.keep ? { keep: e.keep } : {}),
    ...(e.anchor ? { anchor: e.anchor } : {}),
    ...(e.attempts?.length ? { attempts: e.attempts } : {}),
    ...(isMark(e) ? { mark: true } : {}),
  };
}

/** Every piece of feedback on a composition, as notes, oldest first. */
export function notesOf(p: Project, composition: string): (Note & { mark?: boolean })[] {
  return new Library(p)
    .examples({ composition, all: true })
    .filter((e) => e.scope !== 'asset' && e.scope !== 'reference')
    .map(asNote);
}

/** One piece of feedback on a composition, changed in place by `fn` and saved. */
export function onFeedback(p: Project, composition: string, id: string, fn: (e: Example) => void): Note {
  const lib = new Library(p);
  let e: Example;
  try {
    e = lib.example(id);
  } catch {
    throw new Error(`note ${id} not found`);
  }
  if (e.composition !== composition) throw new Error(`note ${id} not found in ${composition}`);
  fn(e);
  lib.save(e);
  return asNote(e);
}
