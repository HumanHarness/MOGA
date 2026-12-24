// Presets on disk (docs/decisions/tsx-format.md, presets): `presets/<name>.layer.tsx`, each one `<Layer>` whose
// `takes` declares its ports (core/presets.ts). Listed with what each takes and whether it is sound, saved from a layer
// of a composition, and applied to a layer of a composition: one write of that file, its graph.json following, as
// every write of a layer's nodes (ops/tsx-nodes.ts `writeLayer`).
import { inlineShared } from '../core/tsx-shared.ts';
import fs from 'node:fs';
import path from 'node:path';
import { printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import { applyPreset, presetBroken, presetFits, presetFromLayer, takesOf, type PortType } from '../core/presets.ts';
import { layerOf, readTsx, writeLayer } from './tsx-nodes.ts';
import { parseTsx } from './tsx-parse.ts';
import { writeFileAtomic } from './write-atomic.ts';
import { refused } from '../core/error-code.ts';

const DIR = 'presets';
/** The file of a preset named `name`. */
export const presetPath = (name: string) => `${DIR}/${name}.layer.tsx`;
const NAME = /^[A-Za-z0-9][\w-]*$/;

/** A preset file in the project, as a project path, checked: presets/<name>.layer.tsx, and there. */
function checkedPreset(dir: string, rel: string): string {
  const norm = path.posix.normalize(rel.replace(/\\/g, '/').replace(/^\/+/, ''));
  if (!/^presets\/[^/]+\.layer\.tsx$/.test(norm)) throw new Error(`"${rel}" is not a preset: presets/<name>.layer.tsx`);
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

/** The project's presets: each with its ports (or why its `takes` cannot be read), what is wrong with it (empty when
 * it is sound) and, given a composition's layer, whether it fits that layer and with which nodes. */
export function listPresets(
  dir: string,
  fit?: { path: string; layer: string },
): { path: string; id: string; ports: Record<string, PortType> | null; why?: string; problems: string[]; fits?: ReturnType<typeof presetFits> }[] {
  const folder = path.join(dir, DIR);
  if (!fs.existsSync(folder)) return [];
  const target = fit ? layerOf(readTsx(dir, fit.path).tree, fit.layer) : null;
  if (fit && !target) throw new Error(`${fit.path} has no <Layer> "${fit.layer}"`);
  return fs
    .readdirSync(folder)
    .filter((f) => f.endsWith('.layer.tsx'))
    .sort()
    .map((f) => {
      const rel = `${DIR}/${f}`;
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
        return { path: rel, id: f.replace(/\.layer\.tsx$/, ''), ports: null, why: (e as Error).message, problems: [(e as Error).message] };
      }
    });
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
  if (!NAME.test(name)) throw new Error(`"${name}" is not a preset's name: a letter or digit first, then letters, digits, - or _`);
  const { tree, path: p } = readTsx(dir, rel);
  const found = layerOf(tree, layerId);
  if (!found) throw new Error(`${p} has no <Layer> "${layerId}"`);
  // a shared value the layer names goes into the preset written out: the preset carries no const of the file's
  const made = presetFromLayer(inlineShared(tree, found.layer), name, how);
  if (!made.ok) throw refused(made);
  const out = presetPath(name);
  if (fs.existsSync(path.join(dir, out)) && !how.replace) throw new Error(`${out} is there already: save it under another name, or replace it`);
  // the composition's imports go along: a component its nodes name is found where it was
  const text = printTree({ $tsx: 1, tops: tree.tops.filter((t) => t.id.startsWith('import:')), form: 'value', root: [made.preset] });
  fs.mkdirSync(path.join(dir, DIR), { recursive: true });
  writeFileAtomic(path.join(dir, out), text);
  return { path: out, preset: made.preset, text };
}

/** apply_preset: a preset written into a layer of a composition (core/presets.ts `applyPreset`), each port bound by
 * `bind`; a preset that is not sound, or a write that would break the layer, is refused with why and nothing is
 * written. Answers the file as written and which of the preset's ids were written anew. */
export function applyPresetTo(dir: string, rel: string, layerId: string, presetRel: string, bind: Record<string, string> = {}) {
  const { preset, path: pp } = readPreset(dir, presetRel);
  const bad = presetBroken(preset);
  if (bad.length) throw new Error(`${pp} is not sound: ${bad.join('; ')}`);
  let renamed: Record<string, string> | undefined;
  const r = writeLayer(dir, rel, layerId, (layer) => {
    const a = applyPreset(layer, preset, bind);
    if (a.ok) renamed = a.renamed;
    return a;
  });
  return { ...r, ...(renamed ? { renamed } : {}) };
}
