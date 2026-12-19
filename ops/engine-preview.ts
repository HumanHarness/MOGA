// What the Studio's preview through the engine loads (docs/decisions/gpu-engine.md, "The Studio's preview through the
// engine"): a composition converted to the engine's source, as an engine export converts it (ops/engine-render.ts), with
// every file it imports, by path, as the Wasm engine's `loadFiles` reads them.
import { planTrackMove, planTrackTrim, planSlip } from '../core/tsx-clip-edit.ts';
import { fpsOf, isTrackTree } from '../core/tsx-tracks.ts';
import { timeEdit, SAME } from '../core/tsx-time.ts';
import { valueOf, sourceOf, keyAt } from '../core/tsx-values.ts';
import { mapSource, type Mapping } from '../core/mapping-input.ts';
import { tsxReader } from '../core/tsx-reader.ts';
import { findElement } from '../core/tsx-attr.ts';
import { projectSheet } from './project-fonts.ts';
import fs from 'node:fs';
import path from 'node:path';
import { isTsxPath, printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import type { Compiled, Tokens } from '../core/types.ts';
import { engineSource, type Tune } from './engine-render.ts';
import { probeMedia } from './media-read.ts';
import { referenceFile } from './references.ts';
import type { Target } from './project.ts';
import { coded } from '../core/error-code.ts';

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
  // The preview compiles from this map alone. Include each referenced local page as a leaf:
  // imports in its scripts are not TSX imports. A pinned preview must use only its own reader.
  const includePage = (src: string) => {
    const v = valueOf(src);
    if (v.kind !== 'text' || !/\.html$/i.test(v.text) || /[\\:\0]/.test(v.text)) return;
    const rel = v.text.replace(/^\.\//, '');
    const parts = rel.split('/');
    if (parts.some((p) => !p || p.startsWith('.') || p === 'node_modules')) return;
    const k = key(path.join(root, rel));
    if (k in files) return;
    let page = root;
    try {
      if (!at) {
        for (const part of parts) {
          page = path.join(page, part);
          if (fs.lstatSync(page).isSymbolicLink()) return;
        }
        if (!fs.statSync(page).isFile()) return;
      }
      files[k] = read(k);
    } catch {
      // A missing page has no declarations. The renderer reports the missing dependency.
    }
  };
  const pages = (nodes: TsxEl[]) => {
    for (const el of nodes) {
      if (el.tag === 'Html' && el.attrs.src) includePage(el.attrs.src);
      pages(el.children);
    }
  };
  const walk = (f: string) => {
    const k = key(f);
    if (k in files || (!at && !fs.existsSync(f))) return;
    const text = read(f);
    files[k] = text;
    if (text.includes('<Html') && key(config) in files) {
      try {
        pages(tsxReader().tree(text).root);
      } catch {
        // Keep compilation diagnostics for incomplete TSX while the source is being edited.
      }
    }
    for (const m of text.matchAll(IMPORT))
      if (m[1]!.startsWith('.')) walk(path.resolve(path.dirname(f), m[1]!));
      else if (m[1]!.startsWith('@')) walk(path.join(root, 'packages', ...m[1]!.split('/')));
  };
  walk(file);
  return { entry: key(file), files };
}

/** A tune as a source can be written with it: a keyframe changed in place (`{ key, still }`, which the native stage sets
 * in the compiled composition: engine/format `Comp::tune`) is written as its `still` value, the value at the playhead,
 * and left out when it has none. */
export function writtenTune(tune: Tune | null | undefined): Tune | null | undefined {
  if (!tune) return tune;
  return Object.fromEntries(
    Object.entries(tune).map(([id, props]) => [
      id,
      Object.fromEntries(
        Object.entries(props).flatMap(([prop, v]) =>
          v && typeof v === 'object' && 'key' in v ? ('still' in v ? [[prop, (v as { still: unknown }).still]] : []) : [[prop, v]],
        ),
      ),
    ]),
  );
}

/** A composition's engine source, or why the engine cannot draw it exactly (the preview then keeps the DOM stage). */
export function enginePreview(dir: string, composition: string, compiled: Compiled, theme?: string, tune?: Tune | null, files?: string): EngineFiles {
  const target: Target = { composition };
  const made = engineSource({ dir, target, compiled, theme, tune: writtenTune(tune), files });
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
  own: Tokens = {},
  theme = 'light',
): EngineFiles & { pickable?: Record<string, string> } {
  const file = path.resolve(dir, rel);
  if (!isTsxPath(rel) || path.relative(dir, file).startsWith('..') || (!read && !fs.existsSync(file)))
    throw coded('composition/missing', { name: path.basename(rel, '.tsx') }, `no TSX composition ${rel}`);
  const got = sourceFiles(file, read ? { root: dir, read } : undefined);
  let tree = parse(got.files[got.entry]!);
  const action = tune?.$timeline;
  if (action) tree = previewTimeline(tree, action);
  if (tune) {
    for (const [id, props] of Object.entries(tune)) {
      if (id === '$timeline' || id === '$token') continue;
      const found = id.includes('/') ? findElement(tree, id) : null;
      const el = found ? ('why' in found ? null : found.el) : findEl(tree.root, id);
      if (!el) continue;
      for (const [prop, value] of Object.entries(props)) {
        if (value && typeof value === 'object' && 'key' in value) {
          const v = valueOf(el.attrs[prop] ?? '');
          if (v.kind !== 'keys') {
            if ('still' in value) el.attrs[prop] = attrSource(value.still);
            continue;
          }
          const edits = Array.isArray(value.key) ? value.key : [value.key];
          let stops = v.stops.flatMap((s) => {
            const change = edits.find((e) => Math.abs(e.at - s.at) < SAME);
            if (!change) return [s];
            const next = { ...s, at: change.to ?? s.at, value: change.value ?? s.value };
            return change.copy ? [s, next] : [next];
          });
          for (const e of edits) if (e.insert) stops = keyAt(stops, e.at, e.value);
          stops.sort((a, b) => a.at - b.at);
          if (!stops.some((s, i) => s.at < 0 || (i > 0 && s.at - stops[i - 1]!.at < SAME))) el.attrs[prop] = sourceOf({ ...v, stops });
        } else if (value && typeof value === 'object' && '$mapping' in value && 'expected' in value) {
          if ((el.attrs[prop] ?? null) === value.expected) el.attrs[prop] = mapSource(value.$mapping as Mapping);
        } else if (value !== undefined) el.attrs[prop] = attrSource(value);
      }
    }
  }
  // Resolve exact token references only. Keep the original source, imports and expressions intact.
  let changed = false;
  const token = tune?.$token;
  const visit = (nodes: TsxEl[]) => {
    for (const node of nodes) {
      for (const [prop, source] of Object.entries(node.attrs)) {
        const match = /^["'](\{[\w.-]+\})["']$/.exec(source);
        if (!match) continue;
        const ref = match[1]!;
        const item = token?.ref === ref ? token : own[ref.slice(1, -1)];
        const v = theme === 'dark' ? (item?.dark ?? item?.value) : item?.value;
        if (typeof v === 'string' || typeof v === 'number') {
          node.attrs[prop] = attrSource(v);
          changed = true;
        }
      }
      visit(node.children);
    }
  };
  if (token || Object.keys(own).length) visit(tree.root);
  if (tune || changed) got.files[got.entry] = printTree(tree);
  const root = tree.root[0];
  const pickable: Record<string, string> = {};
  const walk = (els: TsxEl[]) => {
    for (const e of els) {
      if (e !== root) pickable[e.id] = root!.id;
      walk(e.children);
    }
  };
  if (root) walk([root]);
  return { ...got, pickable };
}

/** Apply the same frame edits as the timeline operations to the disposable preview tree. */
export function previewTimeline(tree: TsxTree, action: Record<string, unknown>): TsxTree {
  const { elements, by, edge, track, new_track, insert, ripple, edit } = action;
  if (!Array.isArray(elements) || !elements.every((e) => typeof e === 'string') || typeof by !== 'number' || !Number.isSafeInteger(by)) return tree;
  if (edit === 'slip') return planSlip(tree, { elements, by }).tree;
  const seconds = by / fpsOf(tree);
  const tracks = isTrackTree(tree);
  if (edit === 'move' && tracks)
    return planTrackMove(tree, {
      elements,
      by,
      track: typeof track === 'string' ? track : undefined,
      new_track: typeof new_track === 'number' ? new_track : undefined,
      insert: insert === true,
      ripple: ripple === true,
    }).tree;
  if (edit === 'trim' && tracks && (edge === 'head' || edge === 'tail'))
    return planTrackTrim(tree, { elements, by: by + 'f', edge, ripple: ripple === true }).tree;
  const result =
    edit === 'move'
      ? timeEdit(tree, { edit, elements, by: seconds })
      : edit === 'trim' && (edge === 'head' || edge === 'tail')
        ? timeEdit(tree, { edit, elements, edge, by: seconds })
        : null;
  return result?.ok ? result.tree : tree;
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

/** A reference video as the engine's source (studio/features/native-stage.tsx, #1499): a composition of the video's own
 * size, rate and length that draws it whole, so the native preview plays a reference on the same stage, frame by frame,
 * as it plays a composition, with its sound when it is under media/. `ref` is a path in the project, or the absolute
 * path of a linked reference (`linked`: the project's `references`); anything else throws, as `/reference` refuses it. */
export function referencePreview(
  dir: string,
  ref: string,
  linked: string[],
): { entry: string; files: Record<string, string>; pickable: Record<string, string> } {
  if (path.isAbsolute(ref) && !linked.map((r) => path.resolve(dir, r)).includes(path.resolve(ref))) throw new Error(`reference "${ref}" is not linked`);
  const file = referenceFile(dir, ref);
  const probe = probeMedia(file);
  const v = probe.video;
  if (!v || !probe.duration) throw new Error(`reference "${ref}" has no video to play`);
  const fps = v.fps ?? 30;
  // named from the project when it is in it, as the engine's sound track then names it, and the stage server reads a
  // sound only from there (studio/ext/moga-native/src/sound.rs)
  const rel = path.relative(dir, file).split(path.sep).join('/');
  const src = rel.startsWith('../') || path.isAbsolute(rel) ? file.split(path.sep).join('/') : rel;
  const entry = path.join(path.resolve(dir), 'out', 'engine', 'reference.tsx');
  const text = [
    'export default (',
    `  <Composition id="reference" width={${v.width}} height={${v.height}} fps={${fps}} duration={${probe.duration}}>`,
    `    <Video id="reference-video" src={${JSON.stringify(src)}} x={${v.width / 2}} y={${v.height / 2}} w={${v.width}} h={${v.height}} />`,
    '  </Composition>',
    ');',
    '',
  ].join('\n');
  return { entry, files: { [entry]: text }, pickable: {} };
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
