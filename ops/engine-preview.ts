// What the Studio's preview through the engine loads (docs/decisions/gpu-engine.md, "The Studio's preview through the
// engine"): a composition converted to the engine's source, as an engine export converts it (ops/engine-render.ts), with
// every file it imports, by path, as the Wasm engine's `loadFiles` reads them.
import { mapSource, type Mapping } from '../core/mapping-input.ts';
import { findElement } from '../core/tsx-attr.ts';
import { projectSheet } from './project-fonts.ts';
import fs from 'node:fs';
import path from 'node:path';
import { isTsxPath, printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import { tsxSounds } from '../core/tsx-sounds.ts';
import type { Compiled, Sound } from '../core/types.ts';
import { engineSource, type Tune } from './engine-render.ts';
import type { Target } from './project.ts';

export type EngineFiles = { entry: string; files: Record<string, string> } | { skipped: string };

const IMPORT = /^\s*import\s+[\w$]+\s+from\s+["']([^"']+)["']/gm;

/** The source at `file` and each file it imports in turn, keyed by absolute path with forward slashes (the engine
 * resolves an import against the importing file's path), with the project's moga.json (the nearest up from it) and
 * the files of its packages a file imports by name (`@moga/motion/title-card.tsx`, from packages/@moga/motion/). */
export function sourceFiles(file: string, at?: { root: string; read: (rel: string) => string }): { entry: string; files: Record<string, string> } {
  const key = (f: string) => path.resolve(f).split(path.sep).join('/');
  const files: Record<string, string> = {};
  let root = at ? path.resolve(at.root) : path.dirname(path.resolve(file));
  while (!at && !fs.existsSync(path.join(root, 'moga.json')) && path.dirname(root) !== root) root = path.dirname(root);
  const config = path.join(root, 'moga.json');
  const read = (f: string) => (at ? at.read(path.relative(root, f).split(path.sep).join('/')) : fs.readFileSync(f, 'utf8'));
  if (at || fs.existsSync(config)) files[key(config)] = read(config);
  const walk = (f: string) => {
    const k = key(f);
    if (k in files || (!at && !fs.existsSync(f))) return;
    const text = read(f);
    files[k] = text;
    for (const m of text.matchAll(IMPORT))
      if (m[1]!.startsWith('.')) walk(path.resolve(path.dirname(f), m[1]!));
      else if (m[1]!.startsWith('@')) walk(path.join(root, 'packages', ...m[1]!.split('/')));
  };
  walk(file);
  return { entry: key(file), files };
}

/** A composition's engine source, or why the engine cannot draw it exactly (the preview then keeps the DOM stage). */
export function enginePreview(dir: string, composition: string, compiled: Compiled, theme?: string, tune?: Tune | null, files?: string): EngineFiles {
  const target: Target = { composition };
  const made = engineSource({ dir, target, compiled, theme, tune, files });
  return 'skipped' in made ? made : sourceFiles(made.file);
}

/** A TSX composition of the project (`compositions/<name>.tsx`) as the engine's source: the file as written, and each
 * file it imports, with no conversion. Values tuned and not yet written are set in the file's tree and printed
 * (core/tsx-tree.ts), so any attribute can be tuned, not only the placing numbers the page sets in place. Each element
 * is pickable, under the composition's id. `parse` reads the file into its tree (ops/tsx-parse.ts, which live sync
 * owns). */
export function tsxPreview(
  dir: string,
  rel: string,
  parse: (text: string) => TsxTree,
  tune?: Tune | null,
  read?: (rel: string) => string,
): EngineFiles & { pickable?: Record<string, string>; sounds?: Sound[] } {
  const file = path.resolve(dir, rel);
  if (!isTsxPath(rel) || path.relative(dir, file).startsWith('..') || (!read && !fs.existsSync(file))) throw new Error(`no TSX composition ${rel}`);
  const got = sourceFiles(file, read ? { root: dir, read } : undefined);
  const tree = parse(got.files[got.entry]!);
  if (tune) {
    for (const [id, props] of Object.entries(tune)) {
      const found = id.includes('/') ? findElement(tree, id) : null;
      const el = found ? ('why' in found ? null : found.el) : findEl(tree.root, id);
      if (!el) continue;
      for (const [prop, value] of Object.entries(props)) {
        if (value && typeof value === 'object' && '$mapping' in value && 'expected' in value) {
          if ((el.attrs[prop] ?? null) === value.expected) el.attrs[prop] = mapSource(value.$mapping as Mapping);
        } else if (value !== undefined) el.attrs[prop] = attrSource(value);
      }
    }
    got.files[got.entry] = printTree(tree);
  }
  const root = tree.root[0];
  const pickable: Record<string, string> = {};
  const walk = (els: TsxEl[]) => {
    for (const e of els) {
      if (e !== root) pickable[e.id] = root!.id;
      walk(e.children);
    }
  };
  if (root) walk([root]);
  return { ...got, pickable, sounds: tsxSounds(tree) };
}

const findEl = (els: TsxEl[], id: string): TsxEl | undefined => {
  for (const e of els) {
    if (e.id === id) return e;
    const inner = findEl(e.children, id);
    if (inner) return inner;
  }
};

/** A value as an attribute's source: a string quoted, anything else (a number, keys, a point) as an expression. */
export const attrSource = (v: unknown) => (typeof v === 'string' ? JSON.stringify(v) : `{${JSON.stringify(v)}}`);

/** Each element the preview can pick, by id, with the group it is in: what the engine page names when it answers
 * `pick`, `hit` and `follow` (the engine's marks carry every id it drew, its own groups' too). */
export function pickable(compiled: Compiled): Record<string, string> {
  return Object.fromEntries(compiled.groups.flatMap((g) => g.layers.map((l) => [l.id, g.id])));
}

/** The folders the Studio's native preview reads itself (studio/ext/moga-native/src/stage.rs, #1499): the runtime
 * folder, whose `stage.html` links the stage's faces and beside which the packs' are, and the project's, its own faces
 * and the clips and pictures its compositions name. A page fetches the same files over HTTP instead. */
export function nativeFolders(dir: string): { runtime: string; dir: string } {
  return { runtime: path.resolve(import.meta.dirname, '../runtime'), dir: path.resolve(dir) };
}

/** The packs' stylesheets of faces (engine/library/<pack>/fonts.css), as the stage server serves them, and the
 * project's own (fonts/fonts.css, ops/project-fonts.ts), beside the stage's (which the page reads from runtime/stage.html). */
export function packSheets(dir?: string): string[] {
  const own = dir ? projectSheet(dir) : null;
  const library = path.resolve(import.meta.dirname, '../engine/library');
  const packs = fs.existsSync(library)
    ? fs
        .readdirSync(library)
        .sort()
        .filter((d) => fs.existsSync(path.join(library, d, 'fonts.css')))
        .map((d) => `/engine/library/${d}/fonts.css`)
    : [];
  return [...(own ? [own] : []), ...packs];
}
