// What a judged example keeps of a composition written in TSX (ops/library.ts make), and where a bad one shows up again
// (lint example/repeat). It keeps the composition's file with the files it imports, so it still means something after the
// work is changed, and the element judged as the source writes it.
import path from 'node:path';
import fs from 'node:fs';
import type { Example, TsxSnapshot } from '../../core/library.ts';
import { coded } from '../../core/error-code.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { importedFile, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { tsxWorld } from '../../core/tsx-world.ts';
import { sourceFiles } from '../engine-preview.ts';
import { examplesFor, type NoteReader } from '../feedback.ts';
import { fingerprint, type Judgement } from '../library.ts';
import type { Project } from '../project.ts';
import { parseTsx } from '../tsx-parse.ts';
import { tsxTarget } from '../tsx-target.ts';

/** An element as it looks, without its name: a copy of it under another id looks the same. */
type Look = [tag: string, attrs: Record<string, string>, children: Look[]];
const lookOf = (e: TsxEl): Look => [e.tag, e.attrs, e.children.map(lookOf)];

const read = (dir: string, rel: string): TsxTree | undefined => {
  const f = path.join(dir, rel);
  if (!fs.existsSync(f)) return undefined;
  try {
    return parseTsx(fs.readFileSync(f, 'utf8'));
  } catch {
    return undefined;
  }
};

/** The composition's file and those of the project it imports, by their project paths. */
function ownFiles(dir: string, rel: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [file, text] of Object.entries(sourceFiles(path.join(dir, rel)).files)) {
    const at = path.relative(path.resolve(dir), file).split(path.sep).join('/');
    if (at.endsWith('.tsx') && !at.startsWith('../')) out[at] = text;
  }
  return out;
}

/** What a mark on a TSX composition keeps, with the fingerprint of the element it is on; undefined for one in JSON. */
export function judgeTsx(
  { dir }: Project,
  i: Judgement,
): { snapshot: TsxSnapshot; hash?: string; track?: string; local?: { from: number; to: number } } | undefined {
  const rel = tsxTarget(dir, i);
  if (!rel) return undefined;
  const world = tsxWorld((r) => read(dir, r), rel);
  if (!world) throw new Error(`${rel} does not read as a composition`);
  const snapshot: TsxSnapshot = { file: rel, files: ownFiles(dir, rel) };
  if (i.scope === 'range' || i.scope === 'frame') {
    const from = i.scope === 'frame' ? (i.t ?? 0) : (i.from ?? 0);
    const to = i.scope === 'frame' ? from : (i.to ?? world.duration);
    if (to < from) throw new Error('to must not be before from');
    return { snapshot: { ...snapshot, from, to } };
  }
  const id = i.scope === 'track' ? i.track : i.scope === 'layer' ? i.layer : undefined;
  if (i.scope !== 'composition' && !id) throw new Error(`scope ${i.scope === 'layer' ? 'element needs element' : 'track needs track'} (an element id)`);
  if (id === undefined || id === 'main') return { snapshot };
  const at = world.element(id);
  const el = elementAt(dir, rel, id);
  if (!at || !el) throw coded('element/missing', { id }, `element "${id}" not found in ${i.composition}`);
  let local: { from: number; to: number } | undefined;
  if (i.from !== undefined) {
    const to = i.to ?? i.from;
    if (i.from < at.start - 1e-3 || to > at.end + 1e-3 || to < i.from)
      throw new Error(`from/to (${i.from}–${to} s) must lie inside ${id} (${+at.start.toFixed(3)}–${+at.end.toFixed(3)} s)`);
    local = { from: +(i.from - at.start).toFixed(3), to: +(to - at.start).toFixed(3) };
  }
  return { snapshot: { ...snapshot, element: id }, hash: fingerprint(lookOf(el)), track: id.split('/').at(-1)!, ...(local ? { local } : {}) };
}

/** An element by its id or its path of ids, also in a file the composition places (`intro/hero`). */
function elementAt(dir: string, rel: string, id: string): TsxEl | undefined {
  const tree = read(dir, rel);
  if (!tree) return undefined;
  const found = findElement(tree, id);
  if (!('why' in found)) return found.el;
  const ids = id.split('/');
  for (let k = ids.length - 1; k > 0; k--) {
    const outer = findElement(tree, ids.slice(0, k).join('/'));
    if ('why' in outer) continue;
    const inside = importedFile(tree, rel, outer.el.tag);
    return inside ? elementAt(dir, inside, ids.slice(k).join('/')) : undefined;
  }
  return undefined;
}

/** Where a bad example is back in a TSX composition: each element, in its file or one it imports, that looks as the one judged did. */
export function repeatsIn(project: Project, rel: string, reader: NoteReader): { example: Example; element: string }[] {
  const bad = new Map(examplesFor(project, reader, { verdict: 'bad' }).flatMap((e) => (e.hash ? [[e.hash, e] as const] : [])));
  if (!bad.size) return [];
  const out: { example: Example; element: string }[] = [];
  const seen = new Set<string>();
  const walk = (file: string, inside: string) => {
    const tree = read(project.dir, file);
    if (!tree || seen.has(file)) return;
    seen.add(file);
    const each = (e: TsxEl) => {
      const element = inside + e.id;
      const example = bad.get(fingerprint(lookOf(e)));
      if (example) out.push({ example, element });
      e.children.forEach(each);
      const placed = importedFile(tree, file, e.tag);
      if (placed) walk(placed, element + '/');
    };
    tree.root.forEach(each);
  };
  walk(rel, '');
  return out;
}
