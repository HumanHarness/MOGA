// Colour configurations (OpenColorIO, docs/decisions/colour.md#ocio) read and evaluated by the engine's own code
// (engine/format/src/ocio, in the Wasm that ops/format-full.ts loads): a config file with the files it
// names, as one bundle, never anything else on the machine. Nothing here belongs to a project yet: the operations
// take a config by its path. The Hub's Worker has no such Wasm (hub/engine/tsx-compile.ts says so).
import fs from 'node:fs';
import path from 'node:path';
import { load } from './format-full.ts';
import type { ColourConfigFault, ViewChoice, ViewOutput, WorkingSpace } from '../core/project-colour.ts';

// What went wrong in the engine's own words (a stable code and, when it is about one, the file and the colour space),
// and a working space: core/project-colour.ts, which the Studio reads too
export type { ColourConfigFault, WorkingSpace };

/** A colour space as a person picks it. */
export type ColourSpaceInfo = {
  name: string;
  aliases: string[];
  family: string;
  encoding: string;
  description: string;
  categories: string[];
  reference: 'scene' | 'display';
  isData: boolean;
  inactive: boolean;
  /** MOGA can convert to and from it; else why not */
  usable: boolean;
  /** MOGA can read media in it (interpret_media ocio:<space>): it holds colour and converts to the reference, as a
   * camera's space defined one way only does without being usable. */
  input: boolean;
  why?: string;
};

export type ColourConfigInfo = {
  name: string;
  description: string;
  version: string;
  /** what the config and every file it uses hash to (XXH3-128): equal on any machine for equal bytes */
  fingerprint: string;
  files: { path: string; bytes: number; unsupported?: string }[];
  roles: Record<string, string>;
  spaces: ColourSpaceInfo[];
  displays: { name: string; active: boolean; views: { name: string; active: boolean; colourSpace?: string; viewTransform?: string; looks?: string }[] }[];
  viewTransforms: { name: string; description?: string; reference: 'scene' | 'display' }[];
  defaultViewTransform?: string;
  looks: { name: string; processSpace: string }[];
  environment: Record<string, string>;
  ignored: string[];
};

export type Converted = { from: string; to: string; fingerprint: string; config: string; identity: boolean; pixels: number[] };

/** A config's own words for a failure, from the JSON the engine throws. */
function fault(e: unknown): Error {
  const raw = e instanceof Error ? e.message : String(e);
  let f: ColourConfigFault | undefined;
  try {
    f = JSON.parse(raw);
  } catch {}
  if (!f?.code) return e instanceof Error ? e : new Error(raw);
  return Object.assign(new Error(f.message), { cause: f });
}

/** A config file (or a folder holding `config.ocio`), from the project's folder when relative. */
export function configFile(projectDir: string, file: string): string {
  const at = path.resolve(projectDir, file);
  const stat = fs.statSync(at, { throwIfNoEntry: false });
  if (!stat) throw new Error(`${file}: no such colour configuration (a .ocio file, or a folder with config.ocio)`);
  if (stat.isDirectory()) {
    const inside = path.join(at, 'config.ocio');
    if (!fs.existsSync(inside)) throw new Error(`${file} is a folder without config.ocio: name the .ocio file`);
    return inside;
  }
  return at;
}

export type Bundle = { config: string; paths: string[]; lengths: Uint32Array; data: Uint8Array };

/** The bundle: the config's text and the files it may name that exist (`bring` gets each from the cloud first, for a
 * project's own copy on a copy that leaves media there), each inside the config's folder once links
 * are followed. Which paths to read the engine says (`ocio_wants`), so a config beside a large folder reads only them. */
export async function bundle(file: string, bring?: (rel: string) => Promise<unknown>): Promise<Bundle> {
  const m = await load();
  await bring?.(path.basename(file));
  const config = fs.readFileSync(file, 'utf8');
  let wants: string[];
  try {
    wants = JSON.parse(m.ocio_wants(config));
  } catch (e) {
    throw fault(e);
  }
  const dir = path.dirname(file);
  const root = fs.realpathSync(dir);
  const paths: string[] = [];
  const parts: Buffer[] = [];
  // a copy that leaves media in the cloud (the web version) brings each file the config may name first
  if (bring) await Promise.all(wants.map((rel) => bring(rel)));
  for (const rel of wants) {
    const at = path.join(dir, ...rel.split('/'));
    if (!fs.existsSync(at)) continue;
    const real = fs.realpathSync(at);
    if (path.relative(root, real).startsWith('..') || path.isAbsolute(path.relative(root, real)))
      throw Object.assign(
        new Error(`"${rel}" links to ${real}, outside the config's folder: a config may only name files in its own folder and below, so it travels whole`),
        {
          cause: { code: 'ocio/path-escape', message: 'link outside the bundle', path: rel } satisfies ColourConfigFault,
        },
      );
    if (!fs.statSync(real).isFile()) continue;
    paths.push(rel);
    parts.push(fs.readFileSync(real));
  }
  return { config, paths, lengths: Uint32Array.from(parts.map((p) => p.length)), data: new Uint8Array(Buffer.concat(parts)) };
}

/** A colour configuration read and checked: its spaces, roles, displays and views, what MOGA cannot use and why, and its
 * fingerprint. Fails when a file it names is missing, leaves its folder or does not read. */
export async function inspectColourConfig(file: string): Promise<ColourConfigInfo> {
  return inspectBundle(await bundle(file));
}

/** RGBA pixels (four numbers each) converted from one colour space of the config to another. */
export async function convertColour(file: string, from: string, to: string, pixels: number[], alpha: 'straight' | 'premultiplied'): Promise<Converted> {
  const [m, b] = await Promise.all([load(), bundle(file)]);
  try {
    return JSON.parse(m.ocio_convert(b.config, b.paths, b.lengths, b.data, from, to, Float32Array.from(pixels), alpha));
  } catch (e) {
    throw fault(e);
  }
}

/** A working space: linear light, and the matrices (rows) between its RGB and the engine's own (linear BT.709, D65). */
/** Every colour space as a working-space choice: its matrices, or why it cannot be one. */
export type WorkingChoice = { name: string; working?: WorkingSpace; error?: ColourConfigFault };

/** The named working space checked (or, without a name, every space as a choice), with the config's fingerprint.
 * A working space must be linear light tied to the engine's colours through the config's aces_interchange role. */
export async function workingSpaces(b: Bundle, name = ''): Promise<{ config: string; choices: WorkingChoice[] }> {
  const m = await load();
  try {
    return JSON.parse(m.ocio_working(b.config, b.paths, b.lengths, b.data, name));
  } catch (e) {
    throw fault(e);
  }
}

/** A file recorded in one of a config's spaces, read into the working space: the space's own name, whether it is a
 * camera's encoding (a video read as its code values, code / 1023, and its light rolled off in an SDR film), and the
 * look stills are drawn with (a `.cube` of `size` points a side: the file's values in, unclipped linear sRGB out). */
export type InputLook = { space: string; fingerprint: string; camera: boolean; cube: string };

/** How a file recorded in `space` (a name, alias or role) reads into the working space `working`; fails with the
 * config's fault (`ocio/unknown-space`, `ocio/not-input` for a data space, `ocio/not-working`). */
export async function inputLook(b: Bundle, space: string, working: string, size = 37): Promise<InputLook> {
  const m = await load();
  try {
    return JSON.parse(m.ocio_input(b.config, b.paths, b.lengths, b.data, space, working, size));
  } catch (e) {
    throw fault(e);
  }
}

/** inspectColourConfig on a bundle already read. */
export async function inspectBundle(b: Bundle): Promise<ColourConfigInfo> {
  const m = await load();
  try {
    return JSON.parse(m.ocio_inspect(b.config, b.paths, b.lengths, b.data));
  } catch (e) {
    throw fault(e);
  }
}

/** Every display and view of the config as a choice from the working space `from`, with the config's fingerprint. */
export async function viewChoices(b: Bundle, from: string): Promise<{ config: string; views: ViewChoice[] }> {
  const m = await load();
  try {
    const r = JSON.parse(m.ocio_views(b.config, b.paths, b.lengths, b.data, from)) as { config: string; views: (ViewChoice & { encoding: string })[] };
    return { config: r.config, views: r.views.map(({ encoding, ...v }) => ({ ...v, ...(encoding ? { encoding } : {}) })) };
  } catch (e) {
    throw fault(e);
  }
}

export type ViewConverted = Converted & { output: ViewOutput };

/** RGBA pixels (four numbers each) from a space to what one display shows through one of its views. */
export async function viewConvert(
  b: Bundle,
  from: string,
  display: string,
  view: string,
  pixels: number[],
  alpha: 'straight' | 'premultiplied',
): Promise<ViewConverted> {
  const m = await load();
  try {
    return JSON.parse(m.ocio_view_convert(b.config, b.paths, b.lengths, b.data, from, display, view, Float32Array.from(pixels), alpha));
  } catch (e) {
    throw fault(e);
  }
}
