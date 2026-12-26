// A preset as a file of its own (docs/decisions/tsx-format.md#presets): a source package that holds the preset at its
// top, <name>.layer.tsx, and under deps/ the shader files, components and pictures it uses (ops/layer-package.ts
// gather). Brought in with import_package it stays whole in packages/<name>/, pinned by its hash, and apply_preset writes
// it into a layer from there. Before it is written it is tried on a layer standing in for what it takes, compiled with
// its files as a composition would have them, so a preset that cannot draw is refused here and not by who receives it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PackedPreset } from '../core/publish-rpc.ts';
import { refused } from '../core/error-code.ts';
import { standIn } from '../core/presets.ts';
import { printTree } from '../core/tsx-tree.ts';
import type { Context } from './context.ts';
import { loadFormat } from './format-load.ts';
import { gather } from './layer-package.ts';
import { fileName, NAME, PRESET_EXT, readAny, SOURCE_COMPONENT, VERSION } from './package-format.ts';
import { packSource, type SourceMeta } from './source-packages.ts';
import { compileTsxSources } from './tsx-compile.ts';
import { parseTsx } from './tsx-parse.ts';
import { presetOf, readPreset } from './tsx-presets.ts';

type Options = {
  /** a preset of the project, or a package's in it */
  preset?: string;
  /** or a layer of a composition, taken as save_preset would */
  path?: string;
  layer?: string;
  name?: string;
  effects?: boolean;
  package?: string;
  to?: string;
} & Partial<Omit<SourceMeta, 'name'>>;

const SIZE = 100;

/** The preset tried on a layer that has what it takes, with its files beside it. */
async function check(name: string, files: Map<string, string>) {
  const tree = parseTsx(files.get(name + PRESET_EXT)!);
  const stand = standIn(tree.root[0]!);
  if (!('layer' in stand)) throw new Error(`${name} is not sound: ${stand.problems.join('; ')}`);
  const attrs = { width: `{${SIZE}}`, height: `{${SIZE}}`, fps: '{30}', duration: '{1}' };
  const entry = '/export/preview.tsx';
  const sources: Record<string, string> = {
    [entry]: printTree({ $tsx: 1, tops: tree.tops, form: 'value', root: [{ id: 'preview', tag: 'Composition', attrs, children: [stand.layer] }] }),
  };
  for (const [file, text] of files) sources['/export/' + file] = text;
  const { diagnostics, composition } = await compileTsxSources(entry, sources);
  const errors = diagnostics.filter((d) => d.severity === 'error');
  if (errors.length || !composition) throw new Error(`Cannot export ${name}: ${errors.map((d) => d.message).join('; ')}`);
}

/** pack_preset: a preset of the project, or a layer as save_preset would save it, written as one .mogapkg file. */
export async function packPreset(ctx: Context, i: Options): Promise<PackedPreset> {
  await loadFormat();
  const dir = ctx.project.dir;
  if ((i.preset === undefined) === (i.path === undefined)) throw new Error('give preset, or path and layer: one of them');
  if (i.path !== undefined && (i.layer === undefined || i.name === undefined)) throw new Error('a layer packed as a preset needs layer and name');
  const from = i.preset !== undefined ? readPreset(dir, i.preset) : presetOf(dir, i.path!, i.layer!, i.name!, { effects: i.effects });
  const called = i.name ?? path.basename(from.path, PRESET_EXT);
  const name = called
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 56);
  if (!SOURCE_COMPONENT.test(name)) throw refused({ why: `"${called}" has no letter or digit to name a package by` });
  // apart from the package of a whole layer of that name (pack_layer), which would take its file's place
  const scoped = i.package ?? `@local/${name}-preset`;
  const version = i.version ?? '1.0.0';
  if (!scoped.startsWith('@') || !NAME.test(scoped) || !VERSION.test(version)) throw new Error('Expected @scope/name and a semantic version');
  const { files, resources, dependencies } = gather(dir, scoped, from.path, new Map([[from.path, { tree: from.tree, out: name + PRESET_EXT }]]));
  await check(name, files);
  const tmp = path.join(ctx.outDir, 'tmp', 'preset-' + crypto.randomUUID());
  try {
    for (const [rel, bytes] of [...files, ...resources]) {
      const file = path.join(tmp, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
    }
    const { bytes, manifest } = packSource(tmp, {
      name: scoped,
      version,
      title: i.title ?? called,
      description: i.description ?? '',
      license: i.license,
      tags: i.tags,
    });
    readAny(bytes);
    const out = i.to ? path.resolve(dir, i.to) : path.join(ctx.outDir, 'packages');
    fs.mkdirSync(out, { recursive: true });
    const file = path.join(out, fileName(manifest));
    fs.writeFileSync(file, bytes);
    return { file, bytes: bytes.length, name: scoped, version, hash: manifest.hash, preset: name, files: Object.keys(manifest.files), dependencies };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
