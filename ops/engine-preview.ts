// What the Studio's preview through the engine loads (docs/decisions/gpu-engine.md, "The Studio's preview through the
// engine"): a composition converted to the engine's source, as an engine export converts it (ops/engine-render.ts), with
// every file it imports, by path, as the Wasm engine's `loadFiles` reads them.
import { planTrackMove, planTrackTrim, planSlip } from '../core/tsx-clip-edit.ts';
import { fpsOf, isTrackTree, switchOf } from '../core/tsx-tracks.ts';
import { timeEdit, SAME, windowOf } from '../core/tsx-time.ts';
import { valueOf, sourceOf, keyAt } from '../core/tsx-values.ts';
import { mapSource, type Mapping } from '../core/mapping-input.ts';
import { findElement } from '../core/tsx-attr.ts';
import { lookAt } from '../core/node-edits.ts';
import { resolvedSource, sharedOf, withShared, writtenValue } from '../core/tsx-shared.ts';
import { projectSheet } from './project-fonts.ts';
import fs from 'node:fs';
import path from 'node:path';
import { tokensFile, withHeld, type HeldToken } from '../core/own-tokens.ts';
import { isTsxPath, printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import type { Compiled } from '../core/types.ts';
import { engineSource, type Tune } from './engine-render.ts';
import { probeMedia } from './media-read.ts';
import { referenceFile } from './references.ts';
import type { Target } from './project.ts';
import { coded } from '../core/error-code.ts';
import { behind } from '../core/format-version.ts';
import { upgradeProject } from '../core/project-format.ts';
import { formatFile, parseFile, type Files } from '../core/sync-patch.ts';
import { parseTsx, TsxError } from './tsx-format-reader.ts';
import { tsxImports } from './tsx-imports.ts';
import { formatFiles } from './format-files.ts';

export type EngineFiles = { entry: string; files: Record<string, string> } | { skipped: string };

/** The source at `file` and each file it imports in turn, keyed by absolute path with forward slashes (the engine
 * resolves an import against the importing file's path), with the project's moga.json (the nearest up from it) and
 * the files of its packages a file imports by name (`@moga/motion/title-card.tsx`, from packages/@moga/motion/).
 * With it come the project's own design tokens (the file moga.json's `tokens` names) and, with `lang`, its translations
 * into it (`locales/<lang>.json`). */
export function sourceFiles(
  file: string,
  at?: { root: string; read: (rel: string) => string },
  lang?: string,
): { entry: string; files: Record<string, string> } {
  const key = (f: string) => path.resolve(f).split(path.sep).join('/');
  const files: Record<string, string> = {};
  let root = at ? path.resolve(at.root) : path.dirname(path.resolve(file));
  while (!at && !fs.existsSync(path.join(root, 'moga.json')) && path.dirname(root) !== root) root = path.dirname(root);
  const config = path.join(root, 'moga.json');
  const read = (f: string) => (at ? at.read(path.relative(root, f).split(path.sep).join('/')) : fs.readFileSync(f, 'utf8'));
  if (at || fs.existsSync(config)) files[key(config)] = read(config);
  const tokens = tokensFile(files[key(config)]);
  if (tokens && (at || fs.existsSync(path.join(root, tokens))))
    try {
      files[key(path.join(root, tokens))] = read(path.join(root, tokens));
    } catch (e) {
      if (!at) throw e;
    }
  const words = lang && path.join(root, 'locales', `${lang}.json`);
  if (words && (at || fs.existsSync(words)))
    try {
      files[key(words)] = read(words);
    } catch (e) {
      // an older version of the project can be from before its translations
      if (!at) throw e;
    }
  const walk = (f: string) => {
    const k = key(f);
    if (k in files || (!at && !fs.existsSync(f))) return;
    const text = read(f);
    files[k] = text;
    if (!text.includes('import')) return;
    let tree: TsxTree;
    try {
      tree = parseTsx(text);
    } catch (e) {
      if (e instanceof TsxError) return; // The compiler locates the error in the original source.
      throw e;
    }
    for (const im of tsxImports(root, { rel: path.relative(root, f), tree })) walk(im.abs);
  };
  walk(file);
  return { entry: key(file), files: inToday(files, key(config), key(root), () => (at ? [] : formatFiles(root))) };
}

/** Sources read from a project of an older format, in today's (core/project-format.ts): a version or a branch from
 * before the project was converted, or a project not opened yet (its cover, a view of a public link). `beside`: the
 * project's files, whose names those written for a group leave alone, as they do when it is moved on disk. */
function inToday(files: Record<string, string>, config: string, root: string, beside: () => string[]): Record<string, string> {
  if (!files[config]) return files;
  const said = parseFile('moga.json', files[config]);
  if (!behind((said as { format?: unknown } | null)?.format)) return files;
  const own = (f: string) => f.slice(root.length + 1);
  const read: Files = Object.fromEntries(
    Object.entries(files).flatMap(([f, text]) => (f.startsWith(`${root}/`) ? [[own(f), f === config ? said : text]] : [])),
  );
  const now = upgradeProject(read, beside());
  return { ...files, ...Object.fromEntries([...now.changed, 'moga.json'].map((f) => [`${root}/${f}`, formatFile(f, now.files[f])])) };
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
 * is pickable, under the composition's id; `locked` names those that are locked, or stand in a locked group or on a
 * locked track, which a click on the frame passes (core/pick-under.ts). `lang` in the answer: the language to compile it in, when the project has (at
 * the version read) translations into it. `parse` reads the file into its tree (ops/tsx-parse.ts, which live sync
 * owns). */
export function tsxPreview(
  dir: string,
  rel: string,
  parse: (text: string) => TsxTree,
  tune?: Tune | null,
  read?: (rel: string) => string,
  lang?: string,
): EngineFiles & { pickable?: Record<string, string>; locked?: string[]; lang?: string } {
  const file = path.resolve(dir, rel);
  if (!isTsxPath(rel) || path.relative(dir, file).startsWith('..') || (!read && !fs.existsSync(file)))
    throw coded('composition/missing', { name: path.basename(rel, '.tsx') }, `no TSX composition ${rel}`);
  const got = sourceFiles(file, read ? { root: dir, read } : undefined, lang);
  let tree = parse(got.files[got.entry]!);
  const action = tune?.$timeline;
  if (action) tree = previewTimeline(tree, action);
  const at = (id: string) => {
    const found = id.includes('/') ? findElement(tree, id) : null;
    return found ? ('why' in found ? null : found.el) : findEl(tree.root, id);
  };
  const look = tune?.$look as { layer?: unknown; node?: unknown } | undefined;
  if (look && typeof look.layer === 'string' && typeof look.node === 'string') lookOnly(tree, at(look.layer), look.node);
  // as saving it does (core/tsx-attr.ts setAttr): a written value for an attribute that names a file's shared value goes
  // into the const, so every element naming it shows it
  const put = (el: TsxEl, prop: string, src: string) => {
    const shared = sharedOf(tree, el.attrs[prop]);
    const written = writtenValue(src);
    if (shared && 'value' in shared && written !== undefined) tree = withShared(tree, shared.name, written);
    else el.attrs[prop] = src;
  };
  if (tune) {
    for (const [id, props] of Object.entries(tune)) {
      if (id === '$timeline' || id === '$token' || id === '$look') continue;
      const el = at(id);
      if (!el) continue;
      for (const [prop, value] of Object.entries(props)) {
        if (value && typeof value === 'object' && 'key' in value) {
          const v = valueOf(resolvedSource(tree, el.attrs[prop]) ?? '');
          if (v.kind !== 'keys') {
            if ('still' in value) put(el, prop, attrSource(value.still));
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
          if (!stops.some((s, i) => i > 0 && s.at - stops[i - 1]!.at < SAME)) put(el, prop, sourceOf({ ...v, stops }));
        } else if (value && typeof value === 'object' && '$mapping' in value && 'expected' in value) {
          if ((el.attrs[prop] ?? null) === value.expected) el.attrs[prop] = mapSource(value.$mapping as Mapping);
        } else if (value !== undefined) put(el, prop, attrSource(value));
      }
    }
  }
  const held = tune?.$token as HeldToken | undefined;
  if (held) holdToken(dir, got.files, held);
  if (tune) got.files[got.entry] = printTree(tree);
  const root = tree.root[0];
  const pickable: Record<string, string> = {};
  const locked: string[] = [];
  const walk = (els: TsxEl[], held: boolean) => {
    for (const e of els) {
      const lock = held || switchOf(e, 'locked') === true;
      if (e !== root) pickable[e.id] = root!.id;
      if (lock) locked.push(e.id);
      walk(e.children, lock);
    }
  };
  if (root) walk([root], false);
  return {
    ...got,
    pickable,
    ...(locked.length ? { locked } : {}),
    ...(lang && Object.keys(got.files).some((f) => f.endsWith(`locales/${lang}.json`)) ? { lang } : {}),
  };
}

/** A token at the value a person is dragging it to, in the preview's files only. */
function holdToken(dir: string, files: Record<string, string>, held: HeldToken) {
  const key = (rel: string) => path.resolve(dir, rel).split(path.sep).join('/');
  const config = files[key('moga.json')];
  const rel = tokensFile(config) ?? 'tokens.json';
  files[key('moga.json')] = JSON.stringify({ ...(config ? JSON.parse(config) : {}), tokens: rel });
  files[key(rel)] = withHeld(files[key(rel)], held);
}

/** One step of a layer's graph shown alone (the Studio's 只看这一步, core/node-edits.ts `lookAt`): the layer at that
 * step, and every other layer left out of the picture, in the preview's tree only. A step that cannot be shown leaves
 * the tree as written. */
function lookOnly(tree: TsxTree, layer: TsxEl | null | undefined, node: string) {
  const got = layer && lookAt(layer, node);
  if (!layer || !got?.ok) return;
  layer.children = got.layer.children;
  const hide = (els: TsxEl[]) => {
    for (const e of els) {
      if (e === layer) continue;
      if (e.tag === 'Layer' && !hasIn(e, layer)) e.attrs.opacity = '{0}';
      else hide(e.children);
    }
  };
  hide(tree.root);
}
const hasIn = (e: TsxEl, x: TsxEl): boolean => e.children.some((c) => c === x || hasIn(c, x));

/** Apply the same frame edits as the timeline operations to the disposable preview tree. */
export function previewTimeline(tree: TsxTree, action: Record<string, unknown>): TsxTree {
  const { elements, edge, track, new_track, insert, overwrite, ripple, edit, from } = action;
  let { by } = action;
  if (!Array.isArray(elements) || !elements.every((e) => typeof e === 'string') || typeof by !== 'number' || !Number.isSafeInteger(by)) return tree;
  // a held move's `by` is from where it started as it was held (`from`, frames): a file read since, which has an earlier
  // move of it already, moves it only the rest of the way (#2457)
  if (edit === 'move' && typeof from === 'number') {
    const starts = elements.flatMap((name) => {
      const f = findElement(tree, name);
      const w = 'why' in f ? null : windowOf(tree, f.path);
      return w && !('why' in w) ? [Math.round(w.start * fpsOf(tree) + 1e-9)] : [];
    });
    if (starts.length) by += from - Math.min(...starts);
  }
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
      overwrite: overwrite === true,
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
