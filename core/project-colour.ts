// What a project keeps of its colour configuration in moga.json (ops/project-colour.ts chooses it,
// docs/decisions/colour.md#project-colour), read the same way by the server, the stage, the web version and renders.

/** Where a project's copies of colour configurations are: the config and every file it uses, one folder each. */
export const COLOUR_DIR = 'media/colour';

/** moga.json `colour`: the copy's config file, the working space by its own name, and BT.709's linear RGB to the
 * working space's (3×3, rows), which every engine draws with. Absent: MOGA's built-in colour management. */
export type ProjectColourSetting = { config: string; working: string; fromBt709: number[][] };

const isMatrix = (m: unknown): m is number[][] =>
  Array.isArray(m) && m.length === 3 && m.every((r) => Array.isArray(r) && r.length === 3 && r.every((v) => typeof v === 'number' && Number.isFinite(v)));

/** The setting in a project's moga.json, or null for the built-in path. A malformed one is refused, not read as
 * built-in: drawing it otherwise would change the film without saying so. */
export function colourSettingOf(config: unknown): ProjectColourSetting | null {
  const c = (config as { colour?: unknown } | null)?.colour;
  if (c === undefined) return null;
  const s = c as Partial<ProjectColourSetting> | null;
  if (!s || typeof s !== 'object' || typeof s.config !== 'string' || typeof s.working !== 'string' || !isMatrix(s.fromBt709))
    throw new Error('moga.json colour must be { config: "<path to its .ocio>", working: "<colour space>", fromBt709: [[…], […], […]] }');
  return { config: s.config, working: s.working, fromBt709: s.fromBt709 };
}

/** The working space's matrix from a project's moga.json, or null for the built-in path or anything malformed. */
export function workingOf(config: unknown): number[][] | null {
  const m = (config as { colour?: { fromBt709?: unknown } } | null)?.colour?.fromBt709;
  return isMatrix(m) ? m : null;
}

/** The formats a colour configuration's own files come in (OpenColorIO's config, LUTs, CDLs): a project package carries
 * them under media/colour/<folder>/, and a folder picked in a browser sends only these. */
export const COLOUR_CONFIG_EXT = /\.(ocio|spi1d|spi3d|spimtx|cube|clf|ctf|csp|3dl|cc|ccc|cdl|txt)$/i;

/** Why a config, a file it uses or a colour space does not work (ocio/… codes, engine/format/src/ocio). */
export type ColourConfigFault = { code: string; message: string; path?: string; space?: string };

/** A working space: its own name, the 3×3 matrices between its linear RGB and the engine's linear BT.709, and the
 * space the config's aces_interchange role ties them through. */
export type WorkingSpace = { name: string; fromEngine: number[][]; toEngine: number[][]; anchor: string };

/** How a project manages colour (project_colour). */
export type ProjectColour =
  | { mode: 'built-in' }
  | {
      mode: 'config';
      /** the copy's config file, from the project's folder */
      config: string;
      /** the working space as chosen */
      working: string;
      name?: string;
      version?: string;
      description?: string;
      fingerprint?: string;
      workingSpace?: WorkingSpace;
      /** every colour space, and why each that cannot be the working space cannot */
      choices?: { name: string; ok: boolean; why?: string }[];
      /** the spaces a video or picture can be read in (interpret_media ocio:<space>), with their family */
      inputs?: { name: string; family: string }[];
      /** the copy does not read, or its working space no longer works, with what to do */
      problem?: ColourConfigFault & { recovery: string };
    };
