import { compositionOf, tabComposition } from './history-list.ts';
// What a deleted library item takes with it from the preview: every tab that shows it (a composition's own tab and
// the tabs of its elements, a reference video's) closes, and its pin goes, since a pin of something gone
// opens nothing. A delete from the library says what went; one made by an agent (CLI, MCP or this window's
// conversation) or another device is found by asking the project what is left after its files change (live.ts). A
// renamed one is not gone: its tabs and pin follow its new name, found in the history's last commits.
/** A tab or a pin: what kind of thing it opens, and which (store.ts Tab). */
type Item = { kind: string; name: string };

/** What the project has, as `info` says it. */
type Has = { compositions: { name: string }[]; tsxOrigins?: Record<string, string> };

/** A pin kept by an earlier MOGA, which opened a composition by its name and an element of it by `layer:`: the tab that
 * shows the same now. */
export function pinNow<T extends Item>(p: T): T & { only?: string } {
  if (p.kind === 'composition') return { ...p, kind: 'tsx', name: `compositions/${p.name}.tsx` };
  const element = p.kind === 'doc' && /^layer:([^#]+)#[^#]*#(.+)$/.exec(p.name);
  return element ? { ...p, kind: 'tsx', name: `compositions/${element[1]}.tsx`, only: element[2]! } : p;
}

/** Something the project no longer has. asset: what a pin made in an earlier MOGA can still name. */
export type Gone = { kind: 'composition' | 'asset' | 'reference'; name: string };

const compositionShown = (t: Item) => (t.kind === 'doc' ? /^layer:([^#]+)#/.exec(t.name)?.[1] : tabComposition(t));
export const trackedItem = (t: Item) => t.kind === 'asset' || compositionShown(t) !== undefined;

/** Whether tab (or pin) `t` shows `g`: a composition's tab, a tab of one of its elements, or a reference's. */
export function shows(t: Item, g: Gone) {
  if (t.kind === g.kind) return t.name === g.name;
  return g.kind === 'composition' && compositionShown(t) === g.name;
}
export const showsAny = (t: Item, gone: Gone[]) => gone.some((g) => shows(t, g));

/** The compositions the open tabs (or pins) show that the project no longer lists, and every asset: none has one now. */
export function missing(open: Item[], has: Has): Gone[] {
  const comps = new Set(has.compositions.map((c) => c.name));
  // a part of a composition is listed by its file alone
  for (const path of Object.keys(has.tsxOrigins ?? {})) comps.add(compositionOf(path)!);
  const out = new Map<string, Gone>();
  for (const t of open) {
    const comp = compositionShown(t);
    if (comp !== undefined && !comps.has(comp)) out.set(`composition:${comp}`, { kind: 'composition', name: comp });
    if (t.kind === 'asset') out.set(`asset:${t.name}`, { kind: 'asset', name: t.name });
  }
  return [...out.values()];
}

/** A commit as `history` lists it, newest first: the files it changed, each by its content's hash before and after. */
export type Commit = { id?: string; op?: string; changes?: { path: string; before: string | null; after: string | null }[] };

/** Follow the latest removal, then only newer moves. A TSX rename also rewrites the root id,
 * so require an explicit rename with one source and one destination when the bytes differ. */
export function renamedTo(g: Gone, commits: Commit[], has: { compositions: { name: string }[] }): string | undefined {
  if (g.kind !== 'composition') return;
  let name = g.name;
  let upto = commits.length;
  while (upto) {
    const i = commits.slice(0, upto).findIndex((c) => c.changes?.some((x) => x.after === null && compositionOf(x.path) === name));
    if (i < 0) break;
    const commit = commits[i]!;
    const changes = commit.changes!;
    const from = changes.find((x) => x.after === null && compositionOf(x.path) === name)!;
    const tsx = from.path.endsWith('.tsx');
    const sameKind = (path: string) => compositionOf(path) !== undefined && path.endsWith('.tsx') === tsx;
    const rewritten = tsx && commit.op === 'rename' && changes.filter((x) => x.after === null && sameKind(x.path)).length === 1;
    const added = changes.filter((x) => x.before === null && x.after && sameKind(x.path) && (rewritten || x.after === from.before));
    if (added.length !== 1) return;
    name = compositionOf(added[0]!.path)!;
    upto = i;
  }
  if (name === g.name) return;
  return has.compositions.some((c) => c.name === name) ? name : undefined;
}

/** Tab (or pin) `t` pointed at what a rename (`from` → `to`) now calls it; itself when it shows something else. */
export function renamedTab<T extends Item>(t: T, kind: Gone['kind'], from: string, to: string): T {
  if (kind === 'composition' && t.kind === 'tsx' && tabComposition(t) === from) return { ...t, name: `compositions/${to}.tsx` };
  if (kind === 'composition' && t.kind === 'doc' && t.name.startsWith(`layer:${from}#`))
    return { ...t, name: `layer:${to}#${t.name.slice(`layer:${from}#`.length)}` };
  return t;
}

/** Which tab comes to the front when tabs close: the one in front if it stays, else the next one that stays after
 * where it stood, else the last one left (a browser's way). `-1` when none is left. */
export function frontAfter(count: number, front: number, stays: (j: number) => boolean) {
  const left = Array.from({ length: count }, (_, j) => j).filter(stays);
  if (!left.length) return -1;
  const k = left.findIndex((j) => j >= front);
  return k >= 0 ? k : left.length - 1;
}

type Tracked = Item & { origin?: string; unverifiedSince?: string | null };

/** Older Hosts lack tsxOrigins. A saved origin still identifies the original
 * path and the version that added it. Use that only for following moves. */
export function navigationStart(item: Tracked, hasOrigins: boolean) {
  if (item.kind !== 'tsx') return;
  if (!item.origin) return { path: item.name, since: item.unverifiedSince };
  if (hasOrigins) return;
  const match = /^([^:]+):(compositions\/.+\.tsx)$/.exec(item.origin);
  if (match) return { path: match[2]!, since: match[1] === 'start' ? '' : match[1] };
}

/** Resolve all items against one snapshot before moving any of them. A path may already
 * belong to a different composition by the time a window reconnects. */
export function destinations(has: Has, commits: Commit[]) {
  const paths = new Map(Object.entries(has.tsxOrigins ?? {}).map(([path, id]) => [id, path]));
  return function destination<T extends Tracked>(item: T): T | null {
    if (item.kind === 'tsx' && item.origin && has.tsxOrigins) {
      const name = paths.get(item.origin);
      return !name ? null : name === item.name ? item : { ...item, name };
    }
    const start = navigationStart(item, !!has.tsxOrigins);
    if (start && start.since !== undefined) {
      const since = start.since;
      if (since === null) return item;
      const end = since === '' ? commits.length : commits.findIndex((c) => c.id === since);
      if (end < 0) return null;
      // We know when this tab was opened. Follow the first removal after that
      // point, even if several other compositions subsequently used its name.
      let path = start.path;
      let moved = since;
      for (let j = end - 1; j >= 0; --j) {
        const c = commits[j]!;
        const changes = c.changes?.filter((x) => x.path.endsWith('.tsx') && compositionOf(x.path) !== undefined) ?? [];
        const from = changes.filter((x) => x.after === null);
        if (!from.some((x) => x.path === path)) continue;
        const added = changes.filter((x) => x.before === null && x.after !== null);
        if (from.length !== 1 || added.length !== 1 || (c.op !== 'rename' && from[0]!.before !== added[0]!.after)) return null;
        path = added[0]!.path;
        moved = c.id ?? moved;
      }
      const next = item.origin
        ? path === item.name
          ? item
          : { ...item, name: path }
        : path === item.name && moved === since
          ? item
          : { ...item, name: path, unverifiedSince: moved };
      return missing([next], has).length ? null : next;
    }
    const gone = missing([item], has)[0];
    const to = gone && renamedTo(gone, commits, has);
    if (gone && !to) return null;
    const next = gone && to ? renamedTab(item, gone.kind, gone.name, to) : item;
    const origin = next.kind === 'tsx' && has.tsxOrigins?.[next.name];
    return origin ? { ...next, origin } : next;
  };
}

export function sameVersion(info: string | null | undefined, page: string | null | undefined, latest: string | null) {
  return (info === undefined || info === latest) && (page === undefined || page === latest);
}
