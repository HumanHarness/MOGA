// A version's files as the project would have them today: a version from before the project was converted to today's
// format (docs/decisions/tsx-format.md#versions) is read through the same conversion, whole, as a file's new form can
// need others written with it. What puts a version back, copies from one or compares with one reads it here; history
// itself keeps every version as it was written.
import { behind } from '../core/format-version.ts';
import { inFormat, upgradeProject } from '../core/project-format.ts';
import { formatFile } from '../core/sync-patch.ts';
import { pageFilesIn } from './format-files.ts';
import { get, show } from './history.ts';
import type { Project } from './project.ts';

/** The last few versions converted, by project and commit: a version never changes. */
const converted = new Map<string, Record<string, string>>();
const KEPT = 4;

/** The files of a version whose text is not what history keeps, as today's format has them: those the conversion
 * changed and those it added. Empty for a version in today's format, or with nothing in TSX. */
export function movedFiles(p: Project, id: string): Record<string, string> {
  const { tree } = get(p, id);
  const files = Object.keys(tree).filter(inFormat);
  if (!files.some((f) => f.endsWith('.tsx'))) return {};
  if (tree['moga.json'] && !behind((show(p, id, 'moga.json') as { format?: unknown } | null)?.format)) return {};
  const key = `${p.dir}\n${id}`;
  let out = converted.get(key);
  if (!out) {
    // history keeps a page written beside its composition; one in a folder of its own is as it is in the project
    const here = pageFilesIn(p.dir);
    const now = upgradeProject(Object.fromEntries(files.map((f) => [f, show(p, id, f)])), [], {
      paths: new Set([...Object.keys(tree), ...here.paths]),
      read: (f) => {
        const text = tree[f] ? show(p, id, f) : here.read(f);
        return typeof text === 'string' ? text : undefined;
      },
    });
    out = Object.fromEntries([...now.changed, 'moga.json'].map((f) => [f, formatFile(f, now.files[f])]));
    if (converted.size >= KEPT) converted.delete(converted.keys().next().value!);
    converted.set(key, out);
  }
  return out;
}

/** A file of a version, as show has it, in today's format; undefined where the version has none. */
export function versionFile(p: Project, id: string, file: string): unknown {
  const moved = movedFiles(p, id)[file];
  if (moved !== undefined) return file.endsWith('.json') ? JSON.parse(moved) : moved;
  return get(p, id).tree[file] ? show(p, id, file) : undefined;
}
