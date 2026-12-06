// One element's history: the versions that changed it (and, for a component layer, its component's code), and going
// back to how it was in one of them while the rest of the project stays as it is now. The Studio's preview header lists
// these for the element or composition in front, so an agent's change to it is taken back without restoring the whole
// project (docs/decisions/studio.md#history-in-the-preview).
import * as MG from '../core/core.ts';
import type { Doc, Layer } from '../core/types.ts';
import * as history from './history.ts';
import type { Commit } from './history.ts';
import type { Project } from './project.ts';

const fileOf = (composition: string) => `compositions/${composition}.json`;

/** What `history` takes on top of its own inputs, and what `restore` takes (ops/registry.ts). */
export const LIST_INPUT = {
  composition: { type: 'string', description: 'Only the commits that changed this composition' },
  element: { type: 'string', description: "With composition: only the commits that changed this element (a component layer's code too)" },
};
export const RESTORE_INPUT = {
  commit: { type: 'string' },
  before: { type: 'boolean', default: false },
  paths: { type: 'array', items: { type: 'string' } },
  composition: { type: 'string', description: 'With element: the composition it is in' },
  element: { type: 'string', description: 'With composition: only this element goes back' },
};

/** `history`'s list: every commit newest first, or those that changed a file, a composition or one element of it. */
export function listed(p: Project, i: { path?: string; composition?: string; element?: string; snapshots?: boolean; limit?: number }) {
  if (i.composition && i.element) return elementCommits(p, i.composition, i.element, i.limit ?? 50);
  const file = i.path ?? (i.composition ? fileOf(i.composition) : undefined);
  return history
    .commits(p)
    .reverse()
    .filter((c) => (!file || c.changes.some((x) => x.path === file)) && (!i.snapshots || c.snapshot))
    .slice(0, i.limit ?? 50)
    .map(({ tree: _t, ...c }) => c);
}
/** `restore`: one element of a composition, or the files (all, or `paths`). */
export const restoreIn = (p: Project, i: { commit: string; before?: boolean; paths?: string[]; composition?: string; element?: string }) =>
  i.composition && i.element
    ? restoreElement(p, i.commit, i.composition, i.element, { before: i.before })
    : history.restore(p, i.commit, { before: i.before, paths: i.paths });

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
export function elementCommits(p: Project, composition: string, id: string, limit = 50): Omit<Commit, 'tree'>[] {
  const tag = tagOf(elementNow(p, composition, id));
  const code = tag ? `components/${tag}/` : null;
  const out: Omit<Commit, 'tree'>[] = [];
  for (const c of history.commits(p).reverse()) {
    if (out.length >= limit) break;
    const start = c.op === 'start' && !!elementAt(p, c.id, composition, id);
    if (start || (code && c.changes.some((x) => x.path.startsWith(code))) || changed(p, c, composition, id)) {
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
    if (paths.length) files.push(...history.restore(p, commit, { before: o.before, paths }).files);
  }
  return { to: at, composition, element: id, files };
}
