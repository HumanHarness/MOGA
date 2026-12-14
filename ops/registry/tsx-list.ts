// The project's TSX compositions (compositions/<name>.tsx) where info, list_compositions and search list
// compositions, beside the ones in JSON: each read from its file, with no compiler (issue #1233, surfaces speak TSX).
// Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import { formatOf, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import type { Context } from '../context.ts';
import { notesOf } from '../feedback.ts';
import { labelsOf } from '../labels.ts';
import { metaOf } from '../tsx-meta.ts';
import { parseTsx } from '../tsx-parse.ts';

const IMPORT = /^\s*import\s+[\w$]+\s+from\s+["']\.\/([\w-]+)\.tsx["']/;

/** The names of the TSX compositions in compositions/, with none that a JSON file of the same name already holds. */
export function tsxNames(ctx: Context): string[] {
  const dir = path.join(ctx.project.dir, 'compositions');
  const json = new Set(ctx.project.list('compositions'));
  return fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.tsx'))
        .map((f) => f.slice(0, -4))
        .filter((n) => !json.has(n))
        .sort()
    : [];
}

const read = (ctx: Context, name: string): TsxTree | null => {
  try {
    return parseTsx(fs.readFileSync(path.join(ctx.project.dir, 'compositions', `${name}.tsx`), 'utf8'));
  } catch {
    return null;
  }
};
/** Every element under the root, a clock group (`<id>@time`) not counted. */
const elementsOf = (els: TsxEl[]): TsxEl[] => els.flatMap((e) => [...(e.id.endsWith('@time') ? [] : [e]), ...elementsOf(e.children)]);
/** The compositions a file nests: the ones it imports from beside it. */
const nestsOf = (t: TsxTree) => t.tops.flatMap((x) => IMPORT.exec(x.src)?.[1] ?? []);

/** A TSX composition as info lists one. */
export function tsxSummary(ctx: Context, name: string) {
  const t = read(ctx, name);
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
    openNotes: notesOf(ctx.project, name).filter((x) => x.status !== 'resolved' && !(x as { mark?: boolean }).mark).length,
    format: 'tsx' as const,
  };
}

/** A TSX composition as search finds one: by its title, and its own words (element ids, text, the files it shows,
 * the compositions and components it uses). */
export function tsxHit(ctx: Context, name: string, said: { line: string; words: string[] }) {
  const t = read(ctx, name);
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
