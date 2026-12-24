// What the History list shows of a version: whether it changed anything a person looks at, and the compositions it
// changed. A version that only changed the project's code (its components' files, moga.json's records of packages) has
// nothing to compare in the preview, so the list leaves it out unless asked: importing a package, or a component's
// files changed outside MOGA, would otherwise fill it with rows that all read the same.

import type { ListedCommit } from '../../core/history.ts';

/** A version as the list reads it (studio/api.ts Commit). */
export type Listed = {
  op: string;
  snapshot?: string;
  changes: { path: string }[];
};

/** The project's code and records: changed alone, nothing a composition shows changes with them. */
const QUIET = /^(components\/.+|moga\.json)$/;

/** A version with nothing to look at: no snapshot, and every file it changed is code or a record (or none at all). */
export const quiet = (c: Listed) => !c.snapshot && c.op !== 'start' && c.changes.every((x) => QUIET.test(x.path));

/** A composition in either format, excluding the graph layout kept beside a TSX file. */
export const compositionOf = (file: string) => (!file.endsWith('.graph.json') ? /^compositions\/(.+)\.(?:json|tsx)$/.exec(file)?.[1] : undefined);

/** The composition the tab is showing, by name in either format. */
export function tabComposition(tab: { kind: string; name: string } | null) {
  if (tab?.kind === 'tsx') return compositionOf(tab.name);
  if (tab?.kind === 'composition') return tab.name;
}

/** The composition a timeline is of, by name: one in TSX says its file. */
export const timelineName = (tl: { composition?: string | null } | null | undefined) =>
  tl?.composition ? (compositionOf(tl.composition) ?? tl.composition) : undefined;

/** A conversion may have changed both files in one version. Follow the listed changes back from
 * the project's current format to choose the page for each side, including a since-deleted file. */
export function tsxAt(name: string, version: string, current: boolean, versions: readonly Pick<ListedCommit, 'id' | 'changes'>[]) {
  if (version === 'now') return current;
  const file = 'compositions/' + name + '.tsx';
  for (const c of versions) {
    const change = c.changes.find((x) => x.path === file);
    if (c.id === version) return change ? !!change.after : current;
    if (change) current = !!change.before;
  }
  return current;
}

/** The compositions a version changed, by name, in the order it lists them. */
export const compositionsOf = (c: Listed) => [...new Set(c.changes.flatMap((x) => compositionOf(x.path) ?? []))];

/** The files a version changed other than its compositions (which its chips name), by name. */
export const otherFiles = (c: Listed) => c.changes.filter((x) => !compositionOf(x.path)).map((x) => x.path.replace(/^.*\//, '').replace(/\.json$/, ''));

/** The versions the list shows: every one that is not quiet, and any quiet one `keep` holds (one still waiting for a
 * look), unless `all` asks for every one. */
export function shown<C extends Listed>(all: readonly C[], opts: { all?: boolean; keep?: (c: C) => boolean } = {}) {
  const list = opts.all ? all.slice() : all.filter((c) => !quiet(c) || !!opts.keep?.(c));
  return { list, hidden: all.length - list.length };
}
