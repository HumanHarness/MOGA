// One element's history: the versions that changed it (and, for a component layer, its component's code), and going
// back to how it was in one of them while the rest of the project stays as it is now. The Studio's preview header lists
// these for the element or composition in front, so an agent's change to it is taken back without restoring the whole
// project (docs/decisions/studio.md#history-in-the-preview). One element's part of a change goes back by itself too, the
// fields that change touched and nothing else (rollback; docs/decisions/studio.md#compare-mode).
import fs from 'node:fs';
import path from 'node:path';
import * as MG from '../core/core.ts';
import { findElement as tsxElement } from '../core/tsx-attr.ts';
import { isTree } from '../core/tsx-tree.ts';
import { same } from '../core/sync-patch.ts';
import type { Doc, Layer } from '../core/types.ts';
import { conflictsIn, type Conflict } from './change-conflicts.ts';
import { changes, fileAt, record, setAt, textOf, type Version } from './review.ts';
import { valueAt } from './trail.ts';
import * as history from './history.ts';
import { restore } from './history-restore.ts';
import type { Commit, ListedCommit } from '../core/history.ts';
import type { Project } from './project.ts';
import { compiles } from './history-check.ts';
import { partsFolder } from './tsx-files.ts';

const fileOf = (composition: string) => `compositions/${composition}.json`;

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
  // a composition's files are its own in either format, and its parts (ops/tsx-files.ts)
  const tsx = `compositions/${i.composition}.tsx`;
  const own = (f: string) => (i.path ? f === i.path : f === fileOf(i.composition!) || f === tsx || f.startsWith(`${partsFolder(tsx)}/`));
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
/** `restore`: one element of a composition, or the files (all, or `paths`). */
export const restoreIn = (p: Project, i: { commit: string; before?: boolean; paths?: string[]; composition?: string; element?: string }) =>
  i.composition && i.element
    ? restoreElement(p, i.commit, i.composition, i.element, { before: i.before })
    : restore(p, i.commit, { before: i.before, paths: i.paths });

/** Whether a field path, as history diffs name them (/elements/intro/elements/logo/props/y), is inside element `id`
 * (or is it): a group's history holds its own elements' changes. */
export function inElement(field: string, id: string): boolean {
  const s = field.split('/');
  for (let i = 0; i + 1 < s.length; i++) if (s[i] === 'elements' && s[i + 1] === id) return true;
  return false;
}

/** The element in a composition as it is in a version (null: not there, or the composition is not). */
function elementAt(p: Project, commit: string | null, composition: string, id: string): Layer | null {
  if (!commit || !history.get(p, commit).tree[fileOf(composition)]) return null;
  const doc = history.show(p, commit, fileOf(composition)) as Doc;
  const f = MG.findElement(doc, id);
  return f && f.el.id === id ? f.el : null;
}
function elementNow(p: Project, composition: string, id: string): Layer | null {
  if (!p.list('compositions').includes(composition)) return null;
  const f = MG.findElement(p.get('compositions', composition), id);
  return f && f.el.id === id ? f.el : null;
}
/** The component a layer draws (its props.tag), when it is a component layer. */
const tagOf = (l: Layer | null): string | null => {
  const tag = l?.type === 'component' ? (l.props as { tag?: unknown } | undefined)?.tag : undefined;
  return typeof tag === 'string' && tag ? tag : null;
};

/** Whether a version changed the element: a field inside it, or the composition coming or going with it in it. */
function changed(p: Project, c: Commit, composition: string, id: string): boolean {
  const file = fileOf(composition);
  const ch = c.changes.find((x) => x.path === file);
  if (!ch) return false;
  if (!c.parent || !ch.before || !ch.after) return !!(elementAt(p, c.id, composition, id) ?? elementAt(p, c.parent, composition, id));
  return history.diff(p, c.parent, c.id, file).files.some((f) => f.changes.some((x) => inElement(x.path, id)));
}

/** The versions that changed one element of a composition, newest first: its fields, it coming or going, and for a
 * component layer its component's files (its code is the element too). `limit` versions at most. */
export function elementCommits(p: Project, composition: string, id: string, limit = 50, page: Page = {}): ListedCommit[] {
  const tag = tagOf(elementNow(p, composition, id));
  const code = tag ? `components/${tag}/` : null;
  const out: ListedCommit[] = [];
  for (const c of matching(p, page)) {
    if (out.length >= limit) break;
    const start = c.op === 'start' && !!elementAt(p, c.id, composition, id);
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
    if (edited || start || (code && c.changes.some((x) => x.path.startsWith(code))) || changed(p, c, composition, id)) {
      const { tree: _t, ...rest } = c;
      out.push(rest);
    }
  }
  return out;
}

/** Puts one element of a composition back to how it was in a version (before: just before it), everything else as it is
 * now: there then and now, it is replaced where it is; gone since, it comes back where it was in its group; not there
 * then, it is taken out. A component layer's component files go back with it. The caller records it as a commit. */
export function restoreElement(p: Project, commit: string, composition: string, id: string, o: { before?: boolean } = {}) {
  const c = history.get(p, commit);
  const at = o.before ? c.parent : c.id;
  const then = elementAt(p, at, composition, id);
  const files: string[] = [];
  if (p.list('compositions').includes(composition)) {
    const doc = p.get('compositions', composition);
    const here = MG.findElement(doc, id);
    const now = here && here.el.id === id ? here : null;
    const before = JSON.stringify(now?.el ?? null);
    if (then && now) now.list[now.index] = structuredClone(then);
    else if (now) now.list.splice(now.index, 1);
    else if (then) {
      // back into the group it was in (the composition itself when that group is gone too), at its place there
      const was = MG.findElement(history.show(p, at!, fileOf(composition)) as Doc, id)!;
      const group = was.key.split('/').at(-3);
      const holder = group ? MG.findElement(doc, group) : null;
      const list = holder && holder.el.id === group ? (holder.el.elements ??= []) : (doc.elements ??= []);
      list.splice(Math.min(was.index, list.length), 0, structuredClone(then));
    }
    if (JSON.stringify(then ?? null) !== before) {
      // as it was then, it must fit the composition as it is now (a part of a sequence its group became since needs dur)
      compiles(p, new Map([[fileOf(composition), doc]]));
      p.put('compositions', composition, doc);
      files.push(fileOf(composition));
    }
  }
  // its code goes back too: the component it draws then (or now, when it was not there then)
  const tag = tagOf(then) ?? tagOf(elementNow(p, composition, id));
  if (tag) {
    const dir = `components/${tag}/`;
    const there = at ? Object.keys(history.get(p, at).tree) : [];
    const paths = [...new Set([...history.tracked(p), ...there])].filter((f) => f.startsWith(dir));
    if (paths.length) files.push(...restore(p, commit, { before: o.before, paths }).files);
  }
  return { to: at, composition, element: id, files };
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
  compiles(p, next);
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
