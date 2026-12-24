// A copy whose files are in another format than the room's project (docs/decisions/sync.md#formats): it was converted
// here and not there, or there and not here. What changed here is measured, and goes on top of the project, with every
// side in the newest of their formats (core/sync-format.ts level), so an edit goes with its element to where the
// conversion put it.
import { formatAfter, inDate, major, projectFormat } from '../core/format-version.ts';
import { inFormat } from '../core/project-format.ts';
import { level } from '../core/sync-format.ts';
import { diffFiles, type Change, type Files } from '../core/sync-patch.ts';
import type { Flight } from './live-link.ts';

const formatPaths = (...of: Iterable<string>[]) => new Set(of.flatMap((paths) => [...paths].filter(inFormat)));
const step = (files: Files) => major(projectFormat(files));

/** Whether the room, with the project it has now, will still take the change on its way: one it will not is measured
 * again from here, so it is no part of the project meanwhile. */
export const stands = (flight: Flight, files: Files, rev: number) => inDate(files, rev, flight.changes, flight.made);

/** The project as it is before the room's news is written into it, when the formats of the two or of what is here
 * (local: the files changed here) are not one; none otherwise, as nearly always. */
export function before(shadow: Files, news: Change[], local: Files): Files | undefined {
  const now = step(shadow);
  const here = 'moga.json' in local ? step(local) : now;
  return here === now && major(formatAfter(shadow, news)) === now ? undefined : structuredClone(shadow);
}

type Sides = {
  /** the room's project before its news, whole */
  was: Files;
  /** the files changed here as they are measured: from what, and as they are */
  base: Files;
  local: Files;
  /** the room's project now, whole, and the files about to be written here, with this copy's change on its way */
  now: Files;
  next: Files;
  /** what changed here, measured as it is */
  edits: Change[];
  /** the files to write, added to */
  files: Set<string>;
  /** this copy's files */
  paths: Iterable<string>;
  read: (files: string[]) => Files;
};
/** aside: the files here that hold what changed, when they were in the older format: what to keep of an edit that has
 * no place, as the file it would be in now is not here. */
export type Met = { edits: Change[]; theirs: Change[]; next: Files; aside?: string[] };

/** What changed here and the files to write with every side in one format; none when they are, or nothing changed here
 * (the project is written as it is). */
export function meet(s: Sides): Met | undefined {
  const formats = [{ ...s.was, ...s.base }, { ...s.was, ...s.local }, s.now].map(step);
  if (!s.edits.length || formats.every((f) => f === formats[0])) return undefined;
  const all = formatPaths(Object.keys(s.was), Object.keys(s.now), s.paths);
  const rest = [...all].filter((f) => !s.files.has(f));
  const pick = (from: Files) => Object.fromEntries(rest.flatMap((f) => (from[f] === undefined ? [] : [[f, structuredClone(from[f])]])));
  // a file to write that nothing changed here is as the project was
  const whole = [...s.files].filter((f) => !(f in s.base) && !(f in s.local) && s.was[f] !== undefined);
  const same = Object.fromEntries(whole.map((f) => [f, s.was[f]]));
  const one = level({ ...same, ...pick(s.was), ...s.base }, { ...same, ...s.read(rest), ...s.local }, { ...pick(s.now), ...s.next });
  if (!one) return undefined;
  const edits = diffFiles(one.base, one.local);
  for (const side of [one.base, one.local, one.theirs]) for (const f of Object.keys(side)) s.files.add(f);
  for (const f of all) s.files.add(f);
  return {
    edits,
    theirs: diffFiles(one.base, one.theirs),
    next: one.theirs,
    ...(one.behind ? { aside: [...new Set(s.edits.map((c) => c.file))] } : {}),
  };
}

/** The files to send now, of those changed here (dirty) that can go (ready): a conversion goes whole or not at all, or
 * the room would have a project that says a format some of its files are not in. */
export function wholly(shadow: Files, dirty: Set<string>, ready: string[], read: (files: string[]) => Files): string[] {
  if (!dirty.has('moga.json') || step(read(['moga.json'])) === step(shadow)) return ready;
  const goes = new Set(ready);
  return [...formatPaths(dirty)].every((f) => goes.has(f)) ? ready : ready.filter((f) => !inFormat(f));
}
