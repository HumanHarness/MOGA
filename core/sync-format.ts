// Copies of one synced project in two formats (docs/decisions/sync.md#formats). Opening a project writes it in today's
// format, which moves elements to other places and files, so a change measured in one format says nothing right in
// another: an edit of an element that is now in a file of its own had no place, and a converted file written whole went
// over an edit another copy made in the old one. Two rules keep both:
// - the room takes a change only in the format its project is in, and a conversion only of its newest revision
//   (format-version.ts inDate); one that is not is refused whole, and its copy measures it again from the room's project;
// - a copy measures and merges with all three sides in one format, the newest of them (level).
import { FORMAT, major, projectFormat } from './format-version.ts';
import { upgradeProject } from './project-format.ts';
import type { Files } from './sync-patch.ts';

const step = (files: Files) => major(projectFormat(files));

export type Level = {
  base: Files;
  local: Files;
  theirs: Files;
  /** this copy's files were in an older format than the others */
  behind: boolean;
};

/** The three sides of a merge in one format, the newest of theirs: `base` is what this copy's files (local) are
 * measured from, `theirs` the project they go on top of. None when they are in one already. Each is a whole project,
 * as far as inFormat goes: what an element became depends on the files beside its own. */
export function level(base: Files, local: Files, theirs: Files): Level | undefined {
  const steps = [base, local, theirs].map(step);
  const to = Math.max(...steps);
  if (steps.every((s) => s === to) || to > major(FORMAT)) return undefined;
  const at = (files: Files, k: number) => (steps[k]! < to ? upgradeProject(files).files : files);
  return { base: at(base, 0), local: at(local, 1), theirs: at(theirs, 2), behind: steps[1]! < to };
}
