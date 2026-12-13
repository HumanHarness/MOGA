// Feedback carried by the edit that changes what it is about (docs/decisions/feedback.md §4, §13): every change to a
// composition that has feedback is wrapped, and what the change did to each target (core/feedback-carry.ts) is written
// to the feedback when the change is made. Feedback lives in the library, outside the history, so what each change
// rewrote is kept beside the history (history/feedback-carry.jsonl) and undo and redo put it back and forth with it.
import fs from 'node:fs';
import path from 'node:path';
import * as history from './history.ts';
import { Library } from './library.ts';
import { lookIn, statusOf, worldIn } from './feedback.ts';
import type { Project } from './project.ts';
import type { Example } from '../core/library.ts';
import { feedbackShape } from '../core/feedback-targets.ts';
import { placeFeedback } from '../core/feedback-place.ts';
import { carryFeedback, type Carried, type Edit } from '../core/feedback-carry.ts';

type In = Record<string, any>;
/** The fields a carry rewrites, as they were or became. */
type Snap = Pick<Example, 'composition' | 'targets' | 'time' | 't' | 'to'>;
const FIELDS = ['composition', 'targets', 'time', 't', 'to'] as const;
type Entry = { commit: string; notes: { id: string; before: Snap; after: Snap }[] };

const journal = (p: Project) => path.join(p.dir, 'history', 'feedback-carry.jsonl');
const snap = (e: Example): Snap => structuredClone(Object.fromEntries(FIELDS.filter((k) => e[k] !== undefined).map((k) => [k, e[k]])));
function put(e: Example, s: Snap) {
  const out = { ...e } as Record<string, unknown>;
  for (const k of FIELDS) {
    if (s[k] === undefined) delete out[k];
    else out[k] = s[k];
  }
  return out as Example;
}

/** What the edit did, as feedback needs it. */
function editOf(name: string, i: In, r: In, fps: number): Edit {
  if (name === 'move_keyframes' && !i.copy)
    return { kind: 'keys', moved: (i.keys as In[]).map((k) => ({ element: k.element, value: k.value, t: k.t })), by: i.by / fps };
  if (name === 'trim_elements' && i.edge === 'head') return { kind: 'trim', elements: i.elements };
  if (name === 'split_element' && typeof r?.added === 'string') return { kind: 'split', element: i.element, added: r.added };
  if (name === 'nest_elements' && Array.isArray(r?.moved)) return { kind: 'nest', elements: r.moved, into: r.element };
  if (name === 'rename' && i.kind === 'composition') return { kind: 'rename', from: i.from, to: i.to };
  return { kind: 'other' };
}

/** Runs `change` (one operation) and carries the feedback of the composition it changes; undo and redo put back what
 * the change they take back or put back rewrote. */
export async function carried<T>(p: Project, name: string, i: In, change: () => T | Promise<T>): Promise<T> {
  if (name === 'undo' || name === 'redo') {
    const r = await change();
    replay(p, r as In);
    return r;
  }
  const home = name === 'rename' ? (i.kind === 'composition' ? i.from : undefined) : i.composition;
  if (typeof home !== 'string' || !p.list('compositions').includes(home)) return change();
  const lib = new Library(p);
  const mine = lib.examples({ composition: home, all: true }).filter((e) => !e.on && e.scope !== 'asset' && e.scope !== 'reference');
  if (!mine.length) return change();
  const look = lookIn(p, home);
  const before = worldIn(p, home);
  const fps = before.near ? 0.5 / before.near : 30;
  const was = mine.map((e) => {
    const t = e.t ?? e.from ?? 0;
    const n: Carried = { ...feedbackShape(e, look), t, ...(e.to !== undefined && e.to > t ? { to: e.to } : {}) };
    return { e, n, placed: placeFeedback({ ...n, status: statusOf(e) }, n, before) };
  });
  const head = history.head(p)?.id;
  const r = await change();
  const commit = history.head(p)?.id;
  if (!commit || commit === head) return r;
  const edit = editOf(name, i, r as In, fps);
  const after = worldIn(p, edit.kind === 'rename' ? edit.to : home);
  const entry: Entry = { commit, notes: [] };
  for (const { e, n, placed } of was) {
    const next = carryFeedback(n, edit, placed, before, after);
    if (!next) continue;
    let now: Example;
    try {
      now = lib.example(e.id);
    } catch {
      continue;
    }
    const { to: _to, ...rest } = now;
    const saved = lib.save({ ...rest, ...next });
    entry.notes.push({ id: e.id, before: { ...snap(e), ...(edit.kind === 'rename' ? { composition: home } : {}) }, after: snap(saved) });
  }
  if (entry.notes.length) fs.appendFileSync(journal(p), JSON.stringify(entry) + '\n');
  return r;
}

/** Undo puts back each piece of feedback as it was before the change it takes back; redo as that change left it. */
function replay(p: Project, r: In | undefined) {
  const id = r?.undoes ?? r?.redoes;
  if (typeof id !== 'string' || !fs.existsSync(journal(p))) return;
  const side = r!.undoes ? 'before' : 'after';
  const lines = fs.readFileSync(journal(p), 'utf8').split('\n');
  const entry = lines
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Entry)
    .findLast((x) => x.commit === id);
  if (!entry) return;
  const lib = new Library(p);
  for (const x of entry.notes) {
    try {
      lib.save(put(lib.example(x.id), x[side]));
    } catch {
      // deleted since: nothing to put back
    }
  }
}
