// The project's TSX compositions (compositions/<name>.tsx) where info, list_compositions and search list
// compositions, beside the ones in JSON: each read from its file, with no compiler (issue #1233, surfaces speak TSX).
// Read by the registry (info, search) and by what an agent is told of the project.
import fs from 'node:fs';
import path from 'node:path';
import { formatOf, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import type { Project } from './project.ts';
import { notesOf } from './feedback.ts';
import { labelsOf } from './labels.ts';
import { metaOf } from './tsx-meta.ts';
import { parseTsx } from './tsx-parse.ts';

const IMPORT = /^\s*import\s+[\w$]+\s+from\s+["']\.\/([\w-]+)\.tsx["']/;

/** The names of the TSX compositions in compositions/, with none that a JSON file of the same name already holds. */
export function tsxNames(project: Project): string[] {
  const dir = path.join(project.dir, 'compositions');
  const json = new Set(project.list('compositions'));
  return fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.tsx'))
        .map((f) => f.slice(0, -4))
        .filter((n) => !json.has(n))
        .sort()
    : [];
}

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
/** Every element under the root, a clock group (`<id>@time`) not counted. */
const elementsOf = (els: TsxEl[]): TsxEl[] => els.flatMap((e) => [...(e.id.endsWith('@time') ? [] : [e]), ...elementsOf(e.children)]);
/** The compositions a file nests: the ones it imports from beside it. */
const nestsOf = (t: TsxTree) => t.tops.flatMap((x) => IMPORT.exec(x.src)?.[1] ?? []);

/** A TSX composition as info lists one. */
export function tsxSummary(project: Project, name: string) {
  const t = read(project, name);
  const f = (t && formatOf(t)) ?? { width: 0, height: 0, fps: 0, duration: 0 };
  const meta = t ? metaOf(t) : {};
  const nests = t ? nestsOf(t) : [];
  return {
    name,
    title: meta.title || name,
    ...labelsOf(meta),
    duration: f.duration,
    elements: t ? elementsOf(t.root[0]?.children ?? []).length : 0,
    nested: nests.length,
    width: f.width,
    height: f.height,
    fps: f.fps,
    nests,
    openNotes: notesOf(project, name).filter((x) => x.status !== 'resolved' && !(x as { mark?: boolean }).mark).length,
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
    words: [...said.words, ...own, ...(t ? nestsOf(t) : [])],
  };
}
