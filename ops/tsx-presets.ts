// Presets on disk (docs/decisions/tsx-format.md, presets): `presets/<name>.layer.tsx`, each one `<Layer>` whose
// `takes` declares its ports (core/presets.ts). Listed with what each takes and whether it is sound, saved from a layer
// of a composition, and applied to a layer of a composition: one write of that file, its graph.json following, as
// every write of a layer's nodes (ops/tsx-nodes.ts `writeLayer`). One brought in from a file (ops/preset-package.ts)
// stays whole in its package, packages/@scope/name/<name>.layer.tsx, and is listed and applied from there.
import { inlineShared } from '../core/tsx-shared.ts';
import fs from 'node:fs';
import path from 'node:path';
import { printTree, type TsxEl, type TsxTop, type TsxTree } from '../core/tsx-tree.ts';
import { applyPreset, presetBroken, presetFits, presetFromLayer, takesOf, type PortType } from '../core/presets.ts';
import { layerOf, readTsx, writeLayer } from './tsx-nodes.ts';
import { parseTsx } from './tsx-parse.ts';
import { writeFileAtomic } from './write-atomic.ts';
import { refused } from '../core/error-code.ts';
import { NAME as PACKAGE } from '../core/source-package-file.ts';
import { PRESET_EXT } from './package-format.ts';

const DIR = 'presets';
/** The file of a preset named `name`. */
export const presetPath = (name: string) => `${DIR}/${name}${PRESET_EXT}`;
const NAME = /^[A-Za-z0-9][\w-]*$/;

/** A preset file in the project, as a project path, checked: presets/<name>.layer.tsx, or one of a package, and there. */
function checkedPreset(dir: string, rel: string): string {
  const norm = path.posix.normalize(rel.replace(/\\/g, '/').replace(/^\/+/, ''));
  const [, name, file] = /^packages\/(@[^/]+\/[^/]+)\/([^/]+)$/.exec(norm) ?? [];
  const known = name === undefined ? /^presets\/[^/]+$/.test(norm) : PACKAGE.test(name) && !file!.startsWith('.');
  if (!known || !norm.endsWith(PRESET_EXT)) throw new Error(`"${rel}" is not a preset: presets/<name>.layer.tsx, or a package's`);
  if (!fs.existsSync(path.join(dir, norm))) throw new Error(`there is no ${norm}`);
  return norm;
}

/** A preset file read: its `<Layer>`. Refused with why when it is not one layer. */
export function readPreset(dir: string, rel: string): { path: string; preset: TsxEl; tree: TsxTree } {
  const p = checkedPreset(dir, rel);
  const tree = parseTsx(fs.readFileSync(path.join(dir, p), 'utf8'));
  const preset = tree.root[0];
  if (!preset || preset.tag !== 'Layer') throw new Error(`${p} is not a preset: its default export is one <Layer>`);
  return { path: p, preset, tree };
}

const folders = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()) : []).map((e) => e.name);

/** Every preset file of the project: its own, then those of the packages brought into it. */
function presetFiles(dir: string): string[] {
  const packages = folders(path.join(dir, 'packages'))
    .filter((scope) => scope.startsWith('@'))
    .flatMap((scope) => folders(path.join(dir, 'packages', scope)).map((name) => `packages/${scope}/${name}`))
    // a package being written beside its place (importSource) is not one yet
    .filter((p) => PACKAGE.test(p.slice('packages/'.length)));
  return [DIR, ...packages.sort()].flatMap((folder) =>
    fs.existsSync(path.join(dir, folder))
      ? fs
          .readdirSync(path.join(dir, folder))
          .filter((f) => f.endsWith(PRESET_EXT))
          .sort()
          .map((f) => `${folder}/${f}`)
      : [],
  );
}

/** What an import statement brings in: the name it is used by, and the file, from the project. */
function importOf(top: TsxTop, from: string): { name: string; file: string } | null {
  const m = /^import\s+([\w$]+)\s+from\s+["']([^"']+)["']/.exec(top.src);
  if (!m) return null;
  const spec = m[2]!;
  return { name: m[1]!, file: spec.startsWith('@') ? `packages/${spec}` : path.posix.normalize(path.posix.join(path.posix.dirname(from), spec)) };
}
/** The statement that imports `file` as `name` in the file `into`. */
function importInto(into: string, name: string, file: string): TsxTop {
  const rel = path.posix.relative(path.posix.dirname(into), file);
  const spec = file.startsWith('packages/@') ? file.slice('packages/'.length) : rel.startsWith('.') ? rel : `./${rel}`;
  return { id: `import:${spec}`, src: `import ${name} from "${spec}";` };
}

/** What `els` name, inside and out: the tags that may be a file's. */
const tagsIn = (els: TsxEl[]): Set<string> => new Set(els.flatMap((e) => [e.tag, ...tagsIn(e.children)]));

/** A preset's elements as a composition can hold them: each file they use imported there, under the name the
 * composition has for it already, else its own, else that name written free; and the composition's statements with
 * the imports it lacked. A file that is not there is refused by name. */
function carryImports(dir: string, into: string, tops: TsxTop[], preset: { path: string; preset: TsxEl; tree: TsxTree }): { preset: TsxEl; tops: TsxTop[] } {
  const used = tagsIn(preset.preset.children);
  const here = tops.flatMap((t) => importOf(t, into) ?? []);
  const taken = new Set(tops.flatMap((t) => /^(?:import|const|function|export const|export function)\s+([\w$]+)/.exec(t.src)?.[1] ?? []));
  const called = new Map<string, string>();
  const added: TsxTop[] = [];
  for (const t of preset.tree.tops) {
    const i = importOf(t, preset.path);
    if (!i || !used.has(i.name)) continue;
    if (!fs.existsSync(path.join(dir, i.file))) throw new Error(`${preset.path} uses ${i.file}, which is not in this project`);
    let name = here.find((h) => h.file === i.file)?.name;
    if (name === undefined) {
      name = i.name;
      for (let n = 2; taken.has(name); n++) name = `${i.name}${n}`;
      taken.add(name);
      added.push(importInto(into, name, i.file));
    }
    called.set(i.name, name);
  }
  const named = (e: TsxEl): TsxEl => ({ ...e, tag: called.get(e.tag) ?? e.tag, children: e.children.map(named) });
  const last = tops.findLastIndex((t) => t.id.startsWith('import:')) + 1;
  return { preset: { ...preset.preset, children: preset.preset.children.map(named) }, tops: [...tops.slice(0, last), ...added, ...tops.slice(last)] };
}

/** The project's presets: each with its ports (or why its `takes` cannot be read), what is wrong with it (empty when
 * it is sound) and, given a composition's layer, whether it fits that layer and with which nodes. */
export function listPresets(
  dir: string,
  fit?: { path: string; layer: string },
): { path: string; id: string; ports: Record<string, PortType> | null; why?: string; problems: string[]; fits?: ReturnType<typeof presetFits> }[] {
  const target = fit ? layerOf(readTsx(dir, fit.path).tree, fit.layer) : null;
  if (fit && !target) throw new Error(`${fit.path} has no <Layer>, <Video> or <Image> "${fit.layer}"`);
  return presetFiles(dir).map((rel) => {
    try {
      const { preset } = readPreset(dir, rel);
      const t = takesOf(preset);
      return {
        path: rel,
        id: preset.id,
        ports: 'why' in t ? null : t.ports,
        ...('why' in t ? { why: t.why } : {}),
        problems: presetBroken(preset),
        ...(target ? { fits: presetFits(preset, target.layer) } : {}),
      };
    } catch (e) {
      return { path: rel, id: path.basename(rel, PRESET_EXT), ports: null, why: (e as Error).message, problems: [(e as Error).message] };
    }
  });
}

/** A layer of a composition as a preset file reads (core/presets.ts `presetFromLayer`), before it is written: with the
 * imports of the components its nodes name, as the file at presets/<name>.layer.tsx finds them. */
export function presetOf(
  dir: string,
  rel: string,
  layerId: string,
  name: string,
  how: { cut?: string[]; effects?: boolean } = {},
): { path: string; preset: TsxEl; tree: TsxTree } {
  if (!NAME.test(name)) throw new Error(`"${name}" is not a preset's name: a letter or digit first, then letters, digits, - or _`);
  const { tree, path: p } = readTsx(dir, rel);
  const found = layerOf(tree, layerId);
  if (!found) throw new Error(`${p} has no <Layer>, <Video> or <Image> "${layerId}"`);
  // a shared value the layer names goes into the preset written out: the preset carries no const of the file's
  const made = presetFromLayer(inlineShared(tree, found.layer), name, how);
  if (!made.ok) throw refused(made);
  const out = presetPath(name);
  const used = tagsIn(made.preset.children);
  const tops = tree.tops.flatMap((t) => {
    const i = importOf(t, p);
    return i && used.has(i.name) ? [importInto(out, i.name, i.file)] : [];
  });
  return { path: out, preset: made.preset, tree: { $tsx: 1, tops, form: 'value', root: [made.preset] } };
}

/** save_preset: a layer of a composition written as presets/<name>.layer.tsx (core/presets.ts `presetFromLayer`: its
 * graph; `cut` nodes made ports; or its effects alone). An existing preset is replaced only when asked. */
export function savePreset(
  dir: string,
  rel: string,
  layerId: string,
  name: string,
  how: { cut?: string[]; effects?: boolean; replace?: boolean } = {},
): { path: string; preset: TsxEl; text: string } {
  const { path: out, preset, tree } = presetOf(dir, rel, layerId, name, how);
  if (fs.existsSync(path.join(dir, out)) && !how.replace) throw new Error(`${out} is there already: save it under another name, or replace it`);
  const text = printTree(tree);
  fs.mkdirSync(path.join(dir, DIR), { recursive: true });
  writeFileAtomic(path.join(dir, out), text);
  return { path: out, preset, text };
}

/** apply_preset: a preset written into a layer of a composition (core/presets.ts `applyPreset`), each port bound by
 * `bind`; a preset that is not sound, or a write that would break the layer, is refused with why and nothing is
 * written. Answers the file as written and which of the preset's ids were written anew. */
export function applyPresetTo(dir: string, rel: string, layerId: string, presetRel: string, bind: Record<string, string> = {}) {
  const read = readPreset(dir, presetRel);
  const bad = presetBroken(read.preset);
  if (bad.length) throw new Error(`${read.path} is not sound: ${bad.join('; ')}`);
  let renamed: Record<string, string> | undefined;
  const r = writeLayer(dir, rel, layerId, (layer, tree) => {
    const { preset, tops } = carryImports(dir, rel, tree.tops, read);
    const a = applyPreset(layer, preset, bind);
    if (a.ok) renamed = a.renamed;
    return a.ok ? { ...a, tops } : a;
  });
  return { ...r, ...(renamed ? { renamed } : {}) };
}
