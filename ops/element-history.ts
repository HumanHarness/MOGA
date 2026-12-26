// One element's history: the versions that changed it. The Studio's preview header lists
// these for the element or composition in front, so an agent's change to it is taken back without restoring the whole
// project (docs/decisions/studio.md#history-in-the-preview). One element's part of a change goes back by itself too, the
// fields that change touched and nothing else (rollback; docs/decisions/studio.md#compare-mode).
import fs from 'node:fs';
import path from 'node:path';
import { findElement as tsxElement } from '../core/tsx-attr.ts';
import { isTree } from '../core/tsx-tree.ts';
import { same } from '../core/sync-patch.ts';
import { conflictsIn, type Conflict } from './change-conflicts.ts';
import { changes, fileAt, record, setAt, textOf, type Version } from './review.ts';
import { valueAt } from './trail.ts';
import * as history from './history.ts';
import type { ListedCommit } from '../core/history.ts';
import type { Project } from './project.ts';

import { partsFolder } from './tsx-files.ts';

type Page = { before?: string; query?: string };

function* matching(p: Project, page: Page) {
  const query = page.query?.trim().toLowerCase();
  let waiting = !!page.before;
  for (const c of history.commits(p).reverse()) {
    if (waiting) {
      waiting = c.id !== page.before;
      continue;
    }
    if (!query || [c.id, c.message, c.snapshot, c.op, c.at].some((value) => value?.toLowerCase().includes(query))) yield c;
  }
}

/** `history`'s list: every commit newest first, or those that changed a file, a composition or one element of it. */
export function listed(p: Project, i: Page & { path?: string; composition?: string; element?: string; snapshots?: boolean; limit?: number }): ListedCommit[] {
  if (i.composition && i.element) return elementCommits(p, i.composition, i.element, i.limit ?? 50, i);
  // a composition's files are its own, the JSON it was before, and its parts (ops/tsx-files.ts)
  const tsx = `compositions/${i.composition}.tsx`;
  const own = (f: string) => (i.path ? f === i.path : f === `compositions/${i.composition}.json` || f === tsx || f.startsWith(`${partsFolder(tsx)}/`));
  const out: ListedCommit[] = [];
  for (const c of matching(p, i)) {
    if ((i.path || i.composition) && !c.changes.some((x) => own(x.path))) continue;
    if (i.snapshots && !c.snapshot) continue;
    const { tree: _tree, ...rest } = c;
    out.push(rest);
    if (out.length >= (i.limit ?? 50)) break;
  }
  return out;
}

/** The versions that changed one element of a composition, newest first: its fields, it coming, going or moving. `limit`
 * versions at most. */
export function elementCommits(p: Project, composition: string, id: string, limit = 50, page: Page = {}): ListedCommit[] {
  const out: ListedCommit[] = [];
  for (const c of matching(p, page)) {
    if (out.length >= limit) break;
    const tsx = `compositions/${composition}.tsx`;
    // Id paths are local to the TSX tree. Compare just the addressed element and its path,
    // including appearance, disappearance and moves. Leave unrelated siblings out.
    const at = (version: string | null) => {
      const tree = version && fileAt(p, version, tsx);
      if (!isTree(tree)) return;
      const hit = tsxElement(tree, id);
      return 'el' in hit ? hit : undefined;
    };
    const edited = (c.op === 'start' ? !!c.tree[tsx] : c.changes.some((x) => x.path === tsx)) && !same(at(c.parent), at(c.id));
    if (edited) {
      const { tree: _t, ...rest } = c;
      out.push(rest);
    }
  }
  return out;
}

/**
 * Takes elements back to what they were before the change, in the files as they are now (everything else stays): each
 * field the change touched goes back to its value before it. A field a later edit changed again is left as it is and
 * named in `conflicts`, unless `force` writes it back too. An element the change added goes; one it removed comes back
 * where it was. The units that went back (a field or more written) are recorded as rolled back, with the note `notes`
 * names for each; one whose every touched field was edited again since is left as it was, and not. Returns the files
 * written, the units that went back, the conflicts left, and the fields that could not be put back (their element is
 * gone since).
 */
export function rollback(p: Project, from: string, to: Version, ids: string[], o: { force?: boolean; notes?: Record<string, string> } = {}) {
  const all = changes(p, from, to);
  const chosen = all.units.filter((u) => ids.includes(u.id));
  const missing = ids.filter((id) => !chosen.some((u) => u.id === id));
  if (missing.length) throw new Error(`no change to "${missing.join('", "')}" in ${from}..${to} (changes lists them)`);
  const next = new Map<string, unknown>();
  const skipped: string[] = [];
  const conflicts: (Conflict & { unit: string })[] = [];
  const reverted: string[] = [];
  for (const u of chosen) {
    const now = fileAt(p, 'now', u.file);
    const left = o.force ? [] : conflictsIn(u, now);
    conflicts.push(...left.map((x) => ({ unit: u.id, ...x })));
    const fields = u.fields.filter((x) => !left.some((c) => c.path === x.path));
    if (fields.length) reverted.push(u.id);
    if (!fields.length) continue;
    if (!next.has(u.file)) next.set(u.file, structuredClone(now));
    const before = fileAt(p, all.from, u.file);
    for (const x of fields) {
      if (x.path === '/') next.set(u.file, structuredClone(before));
      else if (next.get(u.file) === undefined || !setAt(next.get(u.file), x.path, valueAt(before, x.path), before)) skipped.push(`${u.id}${x.path}`);
    }
  }
  for (const [f, v] of next) {
    const abs = path.join(p.dir, f);
    if (v === undefined) fs.rmSync(abs, { force: true });
    else {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, textOf(v));
    }
  }
  record(p, all.from, all.to, reverted, 'rolled_back', o.notes);
  return { from: all.from, to: all.to, units: chosen, reverted, files: [...next.keys()], skipped, conflicts };
}
