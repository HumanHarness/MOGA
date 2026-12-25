// The project's TSX compositions (compositions/<name>.tsx) where info, list_compositions and search list
// compositions, beside the ones in JSON: each read from its file, with no compiler (issue #1233, surfaces speak TSX).
// Read by the registry (info, search) and by what an agent is told of the project.
import fs from 'node:fs';
import path from 'node:path';
import { formatOf, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import { isTrackTree } from '../core/tsx-tracks.ts';
import type { Project } from './project.ts';
import { openNotes } from './feedback.ts';
import { labelsOf } from './labels.ts';
import { hasParts, partsFolder, tsxFiles } from './tsx-files.ts';
import { metaOf } from './tsx-meta.ts';
import { parseTsx } from './tsx-parse.ts';
import { tsxNames } from './tsx-where.ts';
export { tsxNames };

const IMPORT = /^\s*import\s+[\w$]+\s+from\s+["'](\.\.?\/[^"']+)["']/gm;

/** Every composition of the project by name: the ones in JSON, then the TSX ones. */
export const compositionNames = (project: Project): string[] => [...project.list('compositions'), ...tsxNames(project)];

/** A TSX composition's source, or null when the project holds none of that name (or a JSON one holds it). */
export function tsxSource(project: Project, name: string): string | null {
  const file = path.join(project.dir, 'compositions', `${name}.tsx`);
  return !project.list('compositions').includes(name) && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

const read = (project: Project, name: string): TsxTree | null => {
  try {
    return parseTsx(tsxSource(project, name) ?? '');
  } catch {
    return null;
  }
};
/** Every element under the root. */
const elementsOf = (els: TsxEl[]): TsxEl[] => els.flatMap((e) => [e, ...elementsOf(e.children)]);
/** The compositions composition `name` nests: the ones its file, or a file of its parts, imports. */
function nestsOf(project: Project, name: string): string[] {
  const own = `compositions/${name}.tsx`;
  const parts = hasParts(project.dir, own) ? tsxFiles(project.dir).filter((f) => f.startsWith(`${partsFolder(own)}/`)) : [];
  const nests = new Set<string>();
  for (const f of [own, ...parts])
    for (const [, src] of fs.readFileSync(path.join(project.dir, f), 'utf8').matchAll(IMPORT)) {
      const nested = /^compositions\/([\w-]+)\.tsx$/.exec(path.posix.join(path.posix.dirname(f), src!))?.[1];
      if (nested) nests.add(nested);
    }
  return [...nests];
}

/** A TSX composition's label and icon, from its file's meta; the defaults for none, or a file that does not read. */
const tsxLabelsOf = (t: TsxTree | null) => labelsOf(t ? metaOf(t) : undefined, !!t && isTrackTree(t));

/** What the library's row of a TSX composition says of it beside its name: its label and icon, its length, and
 * where it was copied from. */
export function tsxRow(project: Project, name: string) {
  const t = read(project, name);
  const from = t && metaOf(t).from;
  return { ...tsxLabelsOf(t), duration: (t && formatOf(t))?.duration, ...(from ? { from } : {}) };
}

/** A TSX composition as info lists one; `open` counts each composition's open comments. */
export function tsxSummary(project: Project, name: string, open = openNotes(project)) {
  const t = read(project, name);
  const f = (t && formatOf(t)) ?? { width: 0, height: 0, fps: 0, duration: 0 };
  const meta = t ? metaOf(t) : {};
  const nests = t ? nestsOf(project, name) : [];
  return {
    name,
    title: meta.title || name,
    ...tsxLabelsOf(t),
    duration: f.duration,
    elements: t ? elementsOf(t.root[0]?.children ?? []).length : 0,
    nested: nests.length,
    width: f.width,
    height: f.height,
    fps: f.fps,
    nests,
    openNotes: open.get(name) ?? 0,
    format: 'tsx' as const,
  };
}

/** A TSX composition as search finds one: by its title, and its own words (element ids, text, the files it shows,
 * the compositions and components it uses). */
export function tsxHit(project: Project, name: string, said: { line: string; words: string[] }) {
  const t = read(project, name);
  const strings = (src: string | undefined) => (src && /^"[^"]*"$/.test(src) ? [src.slice(1, -1)] : []);
  const own = t ? elementsOf(t.root[0]?.children ?? []).flatMap((e) => [e.id, e.tag, ...strings(e.attrs.text), ...strings(e.attrs.src)]) : [];
  return {
    kind: 'composition',
    id: name,
    title: (t && metaOf(t).title) || name,
    address: name,
    ...(said.line ? { detail: said.line } : {}),
    words: [...said.words, ...own, ...(t ? nestsOf(project, name) : [])],
  };
}
