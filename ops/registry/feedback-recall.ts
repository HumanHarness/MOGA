// Feedback travels without this computer's history. Keep only the sources it refers to, once per
// distinct content, outside the discussion. The mutable targets on the feedback can still follow edits.
import fs from 'node:fs';
import type { FeedbackVersion, NoteReply, Who } from '../../core/types.ts';
import { feedbackShape } from '../../core/feedback-targets.ts';
import { branchText, checkedPath, saveSource } from '../branch-migrate.ts';
import { hiddenFrom, lookIn, reasonOf, statusOf, type NoteReader } from '../feedback.ts';
import * as history from '../history.ts';
import { isMark, Library, type Example } from '../library.ts';
import type { Project } from '../project.ts';
import { filesAt } from './branch-store.ts';

type Files = Record<string, string>;
type Decision = NonNullable<NoteReply['judgement']> & Pick<NoteReply, 'id' | 'by' | 'at' | 'text'> & Pick<Example, 'verdict'>;

function entry(composition: string, has: (rel: string) => boolean) {
  const rel = `compositions/${composition}`;
  if (has(rel + '.tsx')) return rel + '.tsx';
  if (has(rel + '.json')) return rel + '.json';
  throw new Error('Composition missing from this version');
}

function historical(p: Project, composition: string, version: string): Files {
  const saved = history.get(p, version);
  if (saved.id !== version) throw new Error('Give a full version from history');
  const rel = entry(composition, (name) => Object.hasOwn(saved.tree, name));
  if (rel.endsWith('.tsx')) return filesAt(p, version, rel);
  return { [rel]: branchText(p.dir, rel, saved.tree[rel]!, 'base') };
}

export function feedbackVersion(p: Project, e: Example, composition: string, version: string, opening = false): FeedbackVersion {
  const at = { composition, version, ...feedbackShape(e, lookIn(p, composition)) };
  let sources: Files;
  try {
    sources = historical(p, composition, version);
  } catch (error) {
    // Feedback can itself report broken imports. A deliberate judgement requires a readable version.
    if (!opening) throw error;
    return at;
  }
  // JSON feedback from 0.x keeps its local history reference. Do not change the project format on a comment.
  if (opening && !Object.hasOwn(sources, `compositions/${composition}.tsx`)) return at;
  return { ...at, tree: Object.fromEntries(Object.entries(sources).map(([name, source]) => [name, saveSource(p.dir, source)])) };
}

export function opening(p: Project, e: Example, by: Who) {
  // A caller of mark_example can pass extra fields. They cannot supply a person's replies or a saved source.
  delete e.thread;
  delete e.opening;
  e.by = by;
  if (!e.composition || (isMark(e) && (by.kind !== 'person' || e.tags?.includes('variant')))) return;
  const version = e.about ?? e.anchor?.version ?? history.checkpoint(p);
  e.opening = feedbackVersion(p, e, e.composition, version, true);
}

function prior(p: Project, at: FeedbackVersion) {
  const { composition, version, targets, time, tree } = at;
  const position = { composition, version, targets, time };
  try {
    // Older feedback only references this device's local history. Never substitute the current file.
    const files = tree
      ? Object.fromEntries(Object.entries(tree).map(([name, id]) => [name, branchText(p.dir, name, id)]))
      : historical(p, composition, version);
    const path = entry(composition, (rel) => Object.hasOwn(files, rel));
    return { ...position, state: 'available', path, files };
  } catch {
    return { ...position, state: 'unavailable' };
  }
}

function current(p: Project, composition: string) {
  try {
    const file = (rel: string) => checkedPath(p.dir, ...rel.split('/'));
    const path = entry(composition, (rel) => fs.existsSync(file(rel)));
    return { state: 'available', path, files: { [path]: fs.readFileSync(file(path), 'utf8') } };
  } catch {
    return { state: 'unavailable' };
  }
}

/** A person's choice and a discussion's close reason are independent. Tags alone never imply a verdict. */
export function recallFeedback(p: Project, reader: NoteReader, id: string, reply?: string) {
  const e = new Library(p).example(id);
  if (hiddenFrom(e, reader)) throw new Error(`example ${id} not found`);
  if (!e.composition) throw new Error('recall_feedback needs feedback on a composition');
  const composition = e.composition;
  const version = e.about ?? e.anchor?.version;
  const original = e.opening ?? (version ? { composition, version, ...feedbackShape(e) } : undefined);
  const judgements: Decision[] = [];
  if (original && e.verdict && e.by?.kind === 'person' && !(isMark(e) && e.tags?.includes('variant')))
    judgements.push({ ...original, id, by: e.by, at: e.createdAt, text: e.note, verdict: e.verdict });
  for (const r of e.thread ?? []) {
    if (r.judgement && r.by?.kind === 'person') judgements.push({ ...r.judgement, id: r.id, by: r.by, at: r.at, text: r.text });
  }
  const chosen = reply ? judgements.find((j) => j.id === reply) : judgements.at(-1);
  if (reply && !chosen) throw new Error(`no judgement ${reply} on feedback ${id}`);
  return {
    id,
    composition,
    status: statusOf(e),
    closeReason: reasonOf(e),
    review: e.review,
    tags: e.tags ?? [],
    judgements: judgements.map(({ tree: _tree, ...decision }) => decision),
    ...(original ? { before: { ...prior(p, original), by: e.by, text: e.note, at: e.createdAt } } : {}),
    ...(chosen ? { judged: { id: chosen.id, ...prior(p, chosen) } } : {}),
    current: current(p, composition),
  };
}
