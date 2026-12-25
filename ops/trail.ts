// The revision trail (FR7): a note is a thread. The person says what is wrong; the agent answers with what it
// changed (the commit); the person says fixed or not yet, and can go on. When a fix is accepted, the values it set are
// kept: each with the value the person rejected and the one they accepted. An agent's change that sets a kept value
// back to the rejected one is refused (guard), so iterating only moves forward unless the person asks to go back.
import fs from 'node:fs';
import path from 'node:path';
import { whereOfNote } from './where.ts';
import type { Note, NoteReply } from '../core/types.ts';
import { whoWords } from './inbox.ts';
import * as history from './history.ts';
import { fieldDiff } from './history.ts';
import type { Project } from './project.ts';
import { notesOf, type NoteReader } from './feedback.ts';
import { parseFile } from '../core/sync-patch.ts';
import { isTree, isTsxPath } from '../core/tsx-tree.ts';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A value in a document by a history path (/elements/endcard/elements/logo/props/fontSize: items with ids by id). */
export function valueAt(doc: unknown, path: string): unknown {
  let at: any = doc;
  for (const seg of path.split('/').slice(1)) {
    if (at === undefined || at === null) return undefined;
    if (Array.isArray(at)) at = at.find((x) => x && typeof x === 'object' && x.id === seg) ?? at[Number(seg)];
    else at = at[seg];
  }
  return at;
}

/** The file a composition is in: its TSX when it has one. */
const fileOfComposition = (p: Project, composition: string) =>
  fs.existsSync(path.join(p.dir, 'compositions', `${composition}.tsx`)) ? `compositions/${composition}.tsx` : `compositions/${composition}.json`;
/** A TSX file's text as its tree (kept values are fields of it, as history diffs it); anything else as it is. */
const asTree = (file: string, v: unknown) => (isTsxPath(file) && typeof v === 'string' ? ((t) => (isTree(t) ? t : v))(parseFile(file, v)) : v);

/** What the fixes in a note's thread changed in its composition: each field from its first value to its last. */
export function keepOf(p: Project, composition: string, thread: NoteReply[]): Note['keep'] {
  const file = fileOfComposition(p, composition);
  const first = new Map<string, unknown>();
  const last = new Map<string, unknown>();
  for (const r of thread) {
    if (!r.commit) continue;
    const c = history.get(p, r.commit);
    if (!c.parent || !c.changes.some((x) => x.path === file)) continue;
    const before = asTree(file, history.show(p, c.parent, file));
    const after = asTree(file, history.show(p, c.id, file));
    for (const f of fieldDiff(before, after)) {
      if (f.path.startsWith('/notes')) continue;
      if (!first.has(f.path)) first.set(f.path, f.before);
      last.set(f.path, f.after);
    }
  }
  return [...last.keys()].filter((k) => !same(first.get(k), last.get(k))).map((k) => ({ path: k, rejected: first.get(k), accepted: last.get(k) }));
}

/** A composition as history's paths name its fields: its tree when it is in TSX, else its document; null when there is none. */
export function docNow(p: Project, composition: string): unknown {
  const file = fileOfComposition(p, composition);
  if (!fs.existsSync(path.join(p.dir, file))) return null;
  return isTsxPath(file) ? asTree(file, fs.readFileSync(path.join(p.dir, file), 'utf8')) : p.get('compositions', composition);
}

/** Kept values a document sets back to what the person rejected. */
export function regressions(doc: unknown, notes: Note[]): { note: Note; path: string; value: unknown }[] {
  return notes.flatMap((n) =>
    n.review === 'accepted'
      ? (n.keep || [])
          .filter((k) => k.rejected !== undefined && same(valueAt(doc, k.path), k.rejected))
          .map((k) => ({ note: n, path: k.path, value: k.rejected }))
      : [],
  );
}

/**
 * What a change set back to a value the person once rejected, as a reminder for the agent (never a block: the person
 * may well have asked for the old value). Only what this change did, not what was already so before it.
 */
export function reminder(before: unknown, after: unknown, notes: Note[]): string | undefined {
  const was = new Set((before ? regressions(before, notes) : []).map((b) => `${b.note.id}${b.path}`));
  const now = regressions(after, notes).filter((b) => !was.has(`${b.note.id}${b.path}`));
  if (!now.length) return undefined;
  return `Heads-up: this set ${now.map((b) => `${b.path} back to ${JSON.stringify(b.value)}`).join(', ')}, the value the person moved away from in note ${now.map((b) => `${b.note.id} "${b.note.text}"`).join(', ')} (they accepted the fix). Fine if they asked for it; otherwise read trail and keep moving forward.`;
}

/** The story of a composition for an agent: each note's thread with what each change did, its review and what is kept. */
export function trail(p: Project, composition: string, reader: NoteReader = 'person') {
  // a TSX composition is its tree, as history diffs it and kept values name its fields
  const file = fileOfComposition(p, composition);
  const doc = docNow(p, composition);
  const notes = notesOf(p, composition, reader);
  const change = (id: string) => {
    const c = history.get(p, id);
    return {
      message: c.message,
      at: c.at,
      fields: c.parent ? history.diff(p, c.parent, c.id, file).files.flatMap((f) => f.changes.filter((x) => !x.path.startsWith('/notes'))) : [],
    };
  };
  return {
    composition,
    notes: notes.map(({ by, ...n }) => ({
      ...n,
      where: whereOfNote(p, { ...n, composition }),
      ...(by ? { by: whoWords(by) } : {}),
      // who wrote each reply in a few words; its id is for live sync, not for the agent
      thread: (n.thread || []).map(({ id: _id, by: w, ...r }) => ({
        ...r,
        ...(w ? { by: whoWords(w) } : {}),
        ...(r.commit ? { change: change(r.commit) } : {}),
      })),
    })),
    kept: regressions(doc, notes).length ? 'BROKEN: a kept value is back to a rejected one' : 'all kept values hold',
  };
}
