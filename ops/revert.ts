// Revert (FR1): take back one change, any change in history, by applying its inverse to the project as it is now, as
// git revert does. Undo can only take back the last change; revert takes back the third-to-last while keeping the two
// after it. In a JSON file the inverse goes field by field, and elements are found by id, not by place: so a change to
// another element, or another field of the same one, is kept, and an element put back goes in next to its neighbours.
// Only when a field the change touched has changed again since is there a conflict: then nothing is written, and each
// conflict is named with what it was set to and what it is now.
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';
import { current, get, show, type Author, type Commit } from './history.ts';
import * as history from './history.ts';
import { compiles } from './history-check.ts';
import { parseFile } from '../core/sync-patch.ts';
import { isTree, isTsxPath, printTree, type TsxTree } from '../core/tsx-tree.ts';

type Obj = Record<string, unknown>;
type Step = { key: string } | { id: string };
export type Conflict = { file: string; path: string; was: unknown; now: unknown; reason: string };

const obj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const byId = (x: unknown): x is { id: string }[] => Array.isArray(x) && x.every((y) => obj(y) && typeof y.id === 'string');
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const show_ = (steps: Step[]) => '/' + steps.map((s) => ('id' in s ? s.id : s.key)).join('/');

/** The value at a path of steps (an id step finds the item with that id in an array); undefined if it is not there. */
function at(v: unknown, steps: Step[]): unknown {
  for (const s of steps) {
    if ('id' in s) v = Array.isArray(v) ? v.find((x) => obj(x) && x.id === s.id) : undefined;
    else v = obj(v) ? v[s.key] : undefined;
    if (v === undefined) return undefined;
  }
  return v;
}

/** Applies the inverse of a → b (what a change did) to now, in place; returns what could not be taken back. */
function invert(a: unknown, b: unknown, now: unknown, steps: Step[], file: string, out: Conflict[], top = true) {
  if (same(a, b)) return;
  const here = at(now, steps);
  if (byId(a) && byId(b) && Array.isArray(here)) {
    const ids = (l: { id: string }[]) => l.map((x) => x.id);
    const inA = new Set(ids(a)),
      inB = new Set(ids(b));
    // what the change added goes, if no one changed it since
    for (const x of a)
      if (!inB.has(x.id)) {
        const i = here.findIndex((y) => obj(y) && y.id === x.id);
        if (i < 0) continue;
        if (same(here[i], x)) here.splice(i, 1);
        else out.push({ file, path: show_([...steps, { id: x.id }]), was: x, now: here[i], reason: 'added by this change and changed since' });
      }
    // what it removed comes back, next to the neighbour it had
    b.forEach((x, k) => {
      if (inA.has(x.id)) return;
      if (here.some((y) => obj(y) && y.id === x.id)) {
        if (
          !same(
            here.find((y) => obj(y) && y.id === x.id),
            x,
          )
        )
          out.push({
            file,
            path: show_([...steps, { id: x.id }]),
            was: x,
            now: 'another element with this id',
            reason: 'removed by this change, and its id is taken',
          });
        return;
      }
      const before = b
        .slice(0, k)
        .reverse()
        .find((y) => here.some((z) => obj(z) && z.id === y.id));
      const after = b.slice(k + 1).find((y) => here.some((z) => obj(z) && z.id === y.id));
      const i = before ? here.findIndex((z) => obj(z) && z.id === before.id) + 1 : after ? here.findIndex((z) => obj(z) && z.id === after.id) : here.length;
      here.splice(i, 0, structuredClone(x));
    });
    // the ones both sides have: their fields, then their order if the change moved them
    for (const x of b)
      if (inA.has(x.id))
        invert(
          a.find((y) => y.id === x.id),
          x,
          now,
          [...steps, { id: x.id }],
          file,
          out,
          false,
        );
    const common = (l: { id: string }[]) => ids(l).filter((i) => inA.has(i) && inB.has(i));
    const [ca, cb] = [common(a), common(b)];
    if (!same(ca, cb)) {
      const slots = here.map((y, i) => (obj(y) && inA.has(y.id as string) && inB.has(y.id as string) ? i : -1)).filter((i) => i >= 0);
      const cn = slots.map((i) => (here[i] as { id: string }).id);
      if (same(cn, ca)) {
        const items = new Map(slots.map((i) => [(here[i] as { id: string }).id, here[i]]));
        slots.forEach((i, k) => (here[i] = items.get(cb[k])));
      } else if (!same(cn, cb)) out.push({ file, path: show_(steps), was: ca, now: cn, reason: 'reordered by this change and reordered since' });
    }
    return;
  }
  if (obj(a) && obj(b) && obj(here)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      // comments outlive versions: a composition's notes are never taken back
      if (top && k === 'notes') continue;
      invert(a[k], b[k], now, [...steps, { key: k }], file, out, false);
    }
    return;
  }
  // a value: back to what it was, if it is still what the change made it
  const parent = at(now, steps.slice(0, -1));
  const last = steps.at(-1);
  if (!last || !('key' in last) || !obj(parent)) {
    out.push({ file, path: show_(steps), was: a, now: here, reason: 'what it was in is gone' });
    return;
  }
  if (same(here, b)) return;
  if (!same(here, a)) {
    out.push({ file, path: show_(steps), was: a, now: here, reason: 'changed again since' });
    return;
  }
  if (b === undefined) delete parent[last.key];
  else parent[last.key] = structuredClone(b);
}

/** What taking back a commit would write, file by file, and what stands in its way (nothing is written). */
export function plan(p: Project, id: string): { commit: Commit; writes: Map<string, string | null>; conflicts: Conflict[] } {
  const c = get(p, id);
  if (c.op === 'start') throw new Error(`commit ${id} is where history starts: there is nothing to take back`);
  const writes = new Map<string, string | null>();
  const conflicts: Conflict[] = [];
  for (const ch of c.changes) {
    const abs = path.join(p.dir, ch.path);
    const nowText = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
    const json = ch.path.endsWith('.json');
    let after = ch.after ? show(p, c.id, ch.path) : undefined;
    let before = ch.before && c.parent ? show(p, c.parent, ch.path) : undefined;
    let now: unknown = nowText === null ? undefined : json ? current(ch.path, JSON.parse(nowText)) : nowText;
    // a composition in TSX that reads as a tree on every side goes element by element, as JSON does
    const trees = [after, before, now].map((v) => (isTsxPath(ch.path) && typeof v === 'string' ? parseFile(ch.path, v) : v));
    const tsx = trees.every(isTree);
    if (tsx) [after, before, now] = trees;
    const text = (v: unknown) => (json ? JSON.stringify(v, null, 2) + '\n' : tsx ? printTree(v as TsxTree) : String(v));
    // a whole file the change added or removed, or a text file: all or nothing
    if ((!json && !tsx) || before === undefined || after === undefined || now === undefined) {
      if (same(now, before)) continue;
      if (!same(now, after)) {
        conflicts.push({
          file: ch.path,
          path: '/',
          was: after === undefined ? 'no file' : 'the file as this change left it',
          now: now === undefined ? 'no file' : 'changed since',
          reason: 'changed again since',
        });
        continue;
      }
      writes.set(ch.path, before === undefined ? null : text(before));
      continue;
    }
    const next = structuredClone(now);
    const out: Conflict[] = [];
    invert(after, before, next, [], ch.path, out);
    conflicts.push(...out);
    if (!same(next, now)) writes.set(ch.path, text(next));
  }
  return { commit: c, writes, conflicts };
}

/** Takes back one commit, recorded as a commit of its own; throws with the conflicts if any field changed since. */
export function revert(p: Project, id: string, author: Author, call?: string): { commit: Commit | null; files: string[] } {
  history.checkpoint(p);
  const { commit, writes, conflicts } = plan(p, id);
  if (conflicts.length) {
    const lines = conflicts.map(
      (x) => `${x.file} ${x.path}: ${x.reason} (this change made it ${JSON.stringify(x.was)?.slice(0, 80)}, now ${JSON.stringify(x.now)?.slice(0, 80)})`,
    );
    throw new Error(`cannot take back "${commit.message}" cleanly; nothing was changed:\n${lines.join('\n')}`);
  }
  // what it writes must still compile, as an edit must (a dur taken back from a part of a sequence made since)
  compiles(p, new Map([...writes].map(([f, text]) => [f, text === null || !f.endsWith('.json') ? undefined : JSON.parse(text)])));
  for (const [f, text] of writes) {
    const abs = path.join(p.dir, f);
    if (text === null) fs.rmSync(abs, { force: true });
    else {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, text);
    }
  }
  const c = history.record(p, { author, op: 'revert', ...(call ? { call } : {}), message: `撤销：${commit.message}`, reverts: commit.id });
  return { commit: c, files: [...writes.keys()] };
}
