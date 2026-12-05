// What the History list shows of a version: whether it changed anything a person looks at, and the compositions it
// changed. A version that only changed the project's code (its components' files, moga.json's records of packages) has
// nothing to compare in the preview, so the list leaves it out unless asked: importing a package, or a component's
// files changed outside MOGA, would otherwise fill it with rows that all read the same.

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

/** The compositions a version changed, by name, in the order it lists them. */
export const compositionsOf = (c: Listed) => [...new Set(c.changes.flatMap((x) => /^compositions\/(.+)\.json$/.exec(x.path)?.[1] ?? []))];

/** The files a version changed other than its compositions (which its chips name), by name. */
export const otherFiles = (c: Listed) =>
  c.changes.filter((x) => !/^compositions\/.+\.json$/.test(x.path)).map((x) => x.path.replace(/^.*\//, '').replace(/\.json$/, ''));

/** The versions the list shows: every one that is not quiet, and any quiet one `keep` holds (one still waiting for a
 * look), unless `all` asks for every one. */
export function shown<C extends Listed>(all: readonly C[], opts: { all?: boolean; keep?: (c: C) => boolean } = {}) {
  const list = opts.all ? all.slice() : all.filter((c) => !quiet(c) || !!opts.keep?.(c));
  return { list, hidden: all.length - list.length };
}
