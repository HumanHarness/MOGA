// A project's colour configuration (docs/decisions/colour.md#project-colour): MOGA's built-in colour management
// unless someone chooses an OpenColorIO config, which the project then keeps as its own copy, so it opens the same on
// any computer and travels with the project:
//   media/colour/<folder>/    the config and every file it uses, copied whole (bytes, live-synced as media are)
//   moga.json colour          { config: "media/colour/<folder>/<file>.ocio", working: "<colour space>",
//                               fromBt709: BT.709's linear RGB to the working space's, 3×3 by rows }
// A project without `colour` uses the built-in path, and nothing here writes one for it. The working space is the
// space a project's conversions go through (media input, CSTs, views and delivery: #2004–#2006); it must be linear
// light, tied to BT.709's linear light by a matrix (engine/format/src/ocio/working.rs); the engine composites on its
// primaries (engine/src/colour.rs Working). The matrix is kept beside the name, so every engine (native, the web's, the
// Hub's, which reads no configs) draws the same without evaluating the config; project_colour checks it still is what
// the config says.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundle, configFile, inputLook, inspectBundle, workingSpaces, type Bundle } from './colour-config.ts';
import { configSpaceOf } from '../core/colour-interpretations.ts';
import { mediaTable } from './media-ids.ts';
import { tsxFiles } from './tsx-files.ts';
import type { ColourConfigInfo } from './colour-config.ts';
import { coded } from '../core/error-code.ts';
import { brokenViewSelections, clearMonitorView } from './colour-views.ts';
import { exclusive } from './history.ts';
import type { Project } from './project.ts';
import { relPath } from './rel.ts';
import { writeFileAtomic } from './write-atomic.ts';
import {
  COLOUR_CONFIG_EXT,
  COLOUR_DIR,
  colourSettingOf,
  type ColourConfigFault,
  type ProjectColour,
  type ProjectColourSetting,
  type WorkingSpace,
} from '../core/project-colour.ts';

export type { ProjectColour };

/** The project's setting as moga.json has it, or null for the built-in path (core/project-colour.ts). */
export const colourSetting = (p: Project): ProjectColourSetting | null => colourSettingOf(p.config);

const RECOVERY =
  'copy the complete config in again (set_project_colour { config: "<its .ocio or its folder>" }), or go back to MOGA\'s built-in colour management (reset_project_colour). If the project is synced, the file may still be on its way from another device.';

const faultOf = (e: unknown): ColourConfigFault => {
  const cause = (e as { cause?: ColourConfigFault })?.cause;
  return cause?.code ? { ...cause, message: (e as Error).message } : { code: 'ocio/parse', message: e instanceof Error ? e.message : String(e) };
};

/** The project's colour management as it is now: the built-in path, or its config read from its copy, its working space
 * checked, and the choices. A copy that no longer reads is reported with a recovery, never thrown. `bring` gets a file
 * (by its path in the project) that a live copy left in the cloud (ops/live-sync.ts liveBring). */
export async function projectColour(p: Project, bring?: (rel: string) => Promise<unknown>): Promise<ProjectColour> {
  const s = colourSetting(p);
  if (!s) return { mode: 'built-in' };
  const base = { mode: 'config' as const, config: s.config, working: s.working, ...(s.delivery ? { delivery: s.delivery } : {}) };
  let b: Bundle;
  try {
    const dir = path.posix.dirname(s.config);
    b = await bundle(path.join(p.dir, ...s.config.split('/')), bring && ((rel) => bring(path.posix.join(dir, rel))));
    const info = await inspectBundle(b);
    const { choices } = await workingSpaces(b);
    const chosen = await workingSpaces(b, s.working).then(
      (r): { workingSpace?: WorkingSpace; problem?: ColourConfigFault & { recovery: string } } => {
        const w = r.choices[0].working!;
        // the matrix the engines draw with is the one the config gives now (a config changed by hand, or synced in
        // without its moga.json): else frames would differ by computer
        const off = w.fromEngine.flat().some((v, n) => Math.abs(v - s.fromBt709.flat()[n]) > 1e-6);
        if (off)
          return {
            workingSpace: w,
            problem: {
              code: 'ocio/stale',
              message: `moga.json's matrix for ${s.working} is not what the config now gives`,
              recovery: `choose it again (set_project_colour { working: "${s.working}" }) to draw with the config's`,
            },
          };
        return { workingSpace: w };
      },
      (e) => ({ problem: { ...faultOf(e), recovery: `choose another working space (set_project_colour { working }): ${okNames(choices)}` } }),
    );
    return {
      ...base,
      name: info.name,
      version: info.version,
      description: info.description,
      fingerprint: info.fingerprint,
      choices: choices.map((c) => ({ name: c.name, ok: !!c.working, ...(c.error ? { why: c.error.message } : {}) })),
      inputs: info.spaces.filter((sp) => sp.input && !sp.inactive).map((sp) => ({ name: sp.name, family: sp.family, usable: sp.usable })),
      ...chosen,
    };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT')
      return { ...base, problem: { code: 'ocio/missing-file', message: `${s.config} is missing`, path: s.config, recovery: RECOVERY } };
    return { ...base, problem: { ...faultOf(e), recovery: RECOVERY } };
  }
}

const okNames = (choices: { name: string; working?: unknown }[]) => {
  const ok = choices.filter((c) => c.working).map((c) => c.name);
  return ok.length ? `this config's linear spaces are ${ok.join(', ')}` : 'this config has no linear space MOGA can tie to its own colours';
};

/** A folder name for a config's copy: its own folder's name, else its file's, kept to letters, digits, - and _. */
function folderFor(source: string): string {
  const dir = path.basename(path.dirname(source));
  const stem = path.basename(source, path.extname(source));
  const name = (dir && dir !== '.' ? dir : stem).replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return name || 'config';
}

/** Whether a folder already holds exactly these files (the same config chosen again). */
function holds(dir: string, files: Map<string, Buffer>): boolean {
  for (const [rel, bytes] of files) {
    const f = path.join(dir, ...rel.split('/'));
    if (!fs.existsSync(f) || !fs.readFileSync(f).equals(bytes)) return false;
  }
  return true;
}

/** Chooses (or replaces) the project's config and its working space. With a config outside the project's copies, its
 * bundle is copied into media/colour/<folder>/; with only `working`, the current config's space changes. Everything
 * is checked before anything is written: a config that does not read, or a working space that cannot be one, changes
 * nothing. The copy a replaced config had is removed. */
/** What the operation checks a config against before it writes anything: every selection that names one of its spaces
 * (ops/registry/cst-uses.ts for layers' colour space transforms). Throws with what the config would break. */
export type ColourCheck = (info: ColourConfigInfo) => void;

export async function setProjectColour(p: Project, i: ColourChoice, check?: ColourCheck): Promise<ProjectColour> {
  if (!i.files) return choose(p, i, check);
  if (i.config !== undefined) throw new Error('set_project_colour takes a config or its files, not both');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-colour-'));
  try {
    return await choose(p, { config: received(tmp, i.files, i.name), working: i.working, release: i.release }, check);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** What set_project_colour takes: a config by its path, or its folder's files sent whole (from a browser). */
export type ColourChoice = { config?: string; working?: string; files?: { path: string; data: string }[]; name?: string; release?: boolean };

/** A folder's files sent whole, written under `tmp` in a folder of its name: its config file. Only a config's own
 * formats, each inside the folder. */
function received(tmp: string, files: { path: string; data: string }[], name = 'config'): string {
  const dir = path.join(tmp, name.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'config');
  for (const f of files) {
    const parts = f.path.split(/[\\/]/);
    if (parts.some((s) => !s || s === '.' || s === '..') || !COLOUR_CONFIG_EXT.test(f.path))
      throw new Error(`${f.path} is not a file of a colour configuration (a .ocio, LUT or CDL inside its folder)`);
    const out = path.join(dir, ...parts);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(f.data, 'base64'));
  }
  const top = files.map((f) => f.path).filter((rel) => !/[\\/]/.test(rel) && /\.ocio$/i.test(rel));
  const config = top.find((rel) => rel.toLowerCase() === 'config.ocio') ?? (top.length === 1 ? top[0] : undefined);
  if (!config) throw new Error(top.length ? `the folder holds ${top.join(', ')}: name the config config.ocio` : 'the folder holds no .ocio config at its top');
  return path.join(dir, config);
}

async function choose(p: Project, i: { config?: string; working?: string; release?: boolean }, check?: ColourCheck): Promise<ProjectColour> {
  const was = colourSetting(p);
  if (i.config === undefined && i.working === undefined) throw new Error('set_project_colour needs a config, a working space, or both');
  if (i.config === undefined && !was)
    throw new Error('the project uses MOGA\'s built-in colour management: choose a config first (config: "<its .ocio or its folder>")');
  const source = i.config !== undefined ? configFile(p.dir, i.config) : path.join(p.dir, ...was!.config.split('/'));
  const b = await bundle(source);
  const info = await inspectBundle(b);
  // selections that name the config's spaces (a layer's colour space transform): refused before anything is written
  check?.(info);
  const want = i.working ?? was?.working ?? 'scene_linear';
  let working: WorkingSpace;
  try {
    working = (await workingSpaces(b, want)).choices[0].working!;
  } catch (e) {
    const { choices } = await workingSpaces(b).catch(() => ({ choices: [] }));
    throw Object.assign(new Error(`${(e as Error).message} (${okNames(choices)})`), { cause: (e as { cause?: unknown }).cause });
  }
  // every file and layer read in one of the config's spaces still finds it in the new config, before anything is
  // written (docs/decisions/colour.md#input-space)
  const orphaned: ConfigSelection[] = [];
  for (const sel of configSelections(p)) {
    const why = await inputLook(b, sel.space, working.name, 2).then(
      () => undefined,
      (e: Error) => e.message,
    );
    if (why) orphaned.push({ ...sel, why });
  }
  if (orphaned.length) throw selectionsBroken(orphaned, 'the new configuration cannot read them');
  // the choices that depend on the config (docs/decisions/colour.md#views): the delivery view is the project's, so
  // replacing the config under it is refused unless released; this device's monitor view just goes back to the default
  const broken = await brokenViewSelections(p, b, working.name);
  const delivery = broken.find((x) => x.selection === 'delivery');
  if (delivery && !i.release)
    throw Object.assign(
      coded(
        'colour/breaks_delivery',
        { display: delivery.display, view: delivery.view },
        `this would break the project's delivery view (${delivery.display} / ${delivery.view}: ${delivery.why}): choose another with set_delivery_view first, or pass release: true to go back to MOGA's own output`,
      ),
      { selections: broken },
    );
  const files = new Map<string, Buffer>([[path.basename(source), Buffer.from(b.config)]]);
  let at = 0;
  b.paths.forEach((rel, n) => {
    files.set(rel, Buffer.from(b.data.subarray(at, at + b.lengths[n])));
    at += b.lengths[n];
  });
  const copies = path.join(p.dir, ...COLOUR_DIR.split('/'));
  const inside = path.relative(copies, source);
  const isCopy = !inside.startsWith('..') && !path.isAbsolute(inside);
  return exclusive(p, async () => {
    let config: string;
    if (isCopy) config = relPath(p.dir, source);
    else {
      const name = folderFor(source);
      let dir = path.join(copies, name);
      for (let n = 2; fs.existsSync(dir) && !holds(dir, files); n++) dir = path.join(copies, `${name}-${n}`);
      for (const [rel, bytes] of files) {
        const f = path.join(dir, ...rel.split('/'));
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, bytes);
      }
      config = relPath(p.dir, path.join(dir, path.basename(source)));
    }
    const f = path.join(p.dir, 'moga.json');
    const m = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
    const keep = was?.delivery && !delivery ? { delivery: was.delivery } : {};
    const colour: ProjectColourSetting = { config, working: working.name, fromBt709: working.fromEngine, ...keep };
    writeFileAtomic(f, JSON.stringify({ ...m, colour }, null, 2) + '\n');
    if (was && path.posix.dirname(was.config) !== path.posix.dirname(config)) removeCopy(p, was.config);
    if (broken.some((x) => x.selection === 'monitor')) clearMonitorView(p);
    return { ...(await projectColour(p)), ...(broken.length ? { released: broken } : {}) };
  });
}

/** Back to MOGA's built-in colour management: the setting and the config's copy go; media, their camera
 * interpretations and every layer's own edits stay as they are. Refused while a file or a layer is read in one of the
 * config's spaces (ocio:<space>), naming them: built-in colour management has no such space to read it in. */
export async function resetProjectColour(p: Project): Promise<ProjectColour> {
  const using = configSelections(p);
  if (using.length) throw selectionsBroken(using, "MOGA's built-in colour management has no colour configuration to read them in");
  return exclusive(p, () => {
    const was = colourSetting(p);
    if (!was) return { mode: 'built-in' as const };
    const f = path.join(p.dir, 'moga.json');
    const { colour: _, ...m } = JSON.parse(fs.readFileSync(f, 'utf8'));
    writeFileAtomic(f, JSON.stringify(m, null, 2) + '\n');
    removeCopy(p, was.config);
    clearMonitorView(p);
    return { mode: 'built-in' as const };
  });
}

/** A file or a layer read in a space of the project's config: `media` (a media id, with its path) from
 * library/media.json, or `element` a layer's logPreset in a composition (`file`). */
export type ConfigSelection = { space: string; media?: string; path?: string; file?: string; why?: string };

/** Every file and layer the project reads in a space of its colour configuration (ocio:<space>). */
export function configSelections(p: Project): ConfigSelection[] {
  const out: ConfigSelection[] = [];
  for (const [id, e] of Object.entries(mediaTable(p.dir))) {
    const space = configSpaceOf(e.colour);
    if (space !== undefined) out.push({ space, media: `media:${id}`, path: e.path });
  }
  // a layer's logPreset, keyed or not (a layer's cstSource and cstTarget are checked as transforms: registry/cst-uses.ts)
  for (const file of tsxFiles(p.dir)) {
    const seen = new Set<string>();
    for (const space of logPresetSpaces(fs.readFileSync(path.join(p.dir, ...file.split('/')), 'utf8'))) {
      if (seen.has(space)) continue;
      seen.add(space);
      out.push({ space, file });
    }
  }
  return out;
}

/** The config spaces a composition's logPreset attributes name: a quoted value, or each quoted value inside its
 * `{…}` (keys), braces counted so a key's own object stays inside. */
function* logPresetSpaces(text: string): Generator<string> {
  const quoted = String.raw`(["'\`])ocio:((?:(?!\1)[^\n])+)\1`;
  for (const m of text.matchAll(/\blogPreset\s*=\s*/g)) {
    const at = m.index + m[0].length;
    if (text[at] !== '{') {
      const value = new RegExp(quoted, 'y');
      value.lastIndex = at;
      const v = value.exec(text);
      if (v) yield v[2]!;
      continue;
    }
    let end = at;
    for (let depth = 0; end < text.length; end++) {
      if (text[end] === '{') depth++;
      else if (text[end] === '}' && --depth === 0) break;
    }
    for (const q of text.slice(at, end + 1).matchAll(new RegExp(quoted, 'g'))) yield q[2]!;
  }
}

/** Why a change to the project's config is refused: the files and layers it would leave without their space. */
function selectionsBroken(using: ConfigSelection[], why: string): Error {
  const list = using.map((u) => `${u.path ?? u.file} (ocio:${u.space}${u.why ? `: ${u.why}` : ''})`).join('; ');
  const message = `${using.length === 1 ? 'a file or layer is' : `${using.length} files or layers are`} read in a space of the colour configuration, and ${why}: ${list}. Choose another interpretation for each first (interpret_media, or a layer's logPreset), or null for its own colours`;
  return Object.assign(new Error(message), { cause: { code: 'ocio/in-use', message, selections: using } });
}

/** The config's own name for a space a file or a layer is read in (a name, alias or role), checked against the
 * project's config and working space: refused when the project has none or the space cannot be read from. */
export async function inputSpace(p: Project, space: string): Promise<string> {
  const s = colourSetting(p);
  if (!s) {
    const message = `ocio:${space} names a space of a colour configuration, and this project uses MOGA's built-in colour management: choose a config first (set_project_colour), or a built-in camera interpretation`;
    throw Object.assign(new Error(message), { cause: { code: 'ocio/no-config', message } });
  }
  return (await inputLook(await bundle(path.join(p.dir, ...s.config.split('/'))), space, s.working, 2)).space;
}

/** A config's copy, only when it is one of the project's (under media/colour/), never a file elsewhere. */
function removeCopy(p: Project, config: string) {
  const dir = path.posix.dirname(config);
  if (!dir.startsWith(COLOUR_DIR + '/') || dir.split('/').includes('..')) return;
  fs.rmSync(path.join(p.dir, ...dir.split('/')), { recursive: true, force: true });
}
