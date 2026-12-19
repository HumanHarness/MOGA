// What a project keeps of its colour configuration in moga.json (ops/project-colour.ts chooses it,
// docs/decisions/colour.md#project-colour), read the same way by the server, the stage, the web version and renders.

/** Where a project's copies of colour configurations are: the config and every file it uses, one folder each. */
export const COLOUR_DIR = 'media/colour';

/** moga.json `colour`: the copy's config file, the working space by its own name, and BT.709's linear RGB to the
 * working space's (3×3, rows), which every engine draws with. Absent: MOGA's built-in colour management. */
export type ProjectColourSetting = { config: string; working: string; fromBt709: number[][]; delivery?: DisplayView };

/** A display of the project's config and one of its views, by the config's own names (docs/decisions/colour.md#views). */
export type DisplayView = { display: string; view: string };
/** Why the stage cannot write a frame through a display and view: only the engine runs a config's view. */
export const NO_VIEW = "a display and view is drawn by MOGA's engine, which draws TSX: convert the project first (convert_project), or ask for view none";
/** The view a render, exported frame or still was written through, and which choice named it (ops/colour-views.ts
 * deliveryFor): the project's delivery view, this computer's monitor view, or the one asked for. */
export type DeliveredView = DisplayView & { chosen: 'project' | 'monitor' | 'asked' };

const isDisplayView = (v: unknown): v is DisplayView =>
  !!v && typeof v === 'object' && typeof (v as DisplayView).display === 'string' && typeof (v as DisplayView).view === 'string';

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
  if (s.delivery !== undefined && !isDisplayView(s.delivery)) throw new Error('moga.json colour.delivery must be { display: "<display>", view: "<view>" }');
  return {
    config: s.config,
    working: s.working,
    fromBt709: s.fromBt709,
    ...(s.delivery ? { delivery: { display: s.delivery.display, view: s.delivery.view } } : {}),
  };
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
      /** the spaces a video or picture can be read in (interpret_media ocio:<space>), with their family; usable: it
       * converts both ways, so a layer's colour space transform can end in it too */
      inputs?: { name: string; family: string; usable: boolean }[];
      /** the copy does not read, or its working space no longer works, with what to do */
      problem?: ColourConfigFault & { recovery: string };
      /** the display and view renders, stills and covers are delivered through, when one is chosen */
      delivery?: DisplayView;
      /** set_project_colour: the view choices the new config broke and that were let go (release, or this device's
       * monitor view, which goes back to the config's default) */
      released?: BrokenSelection[];
    };

/** What a view ends in: code values for an SDR or an HDR display, or values that are not for a display (linear light,
 * a log curve, data), which a film is never delivered as. */
export type ViewOutput = 'sdr' | 'hdr' | 'not-display';

/** One display and view of the project's config as a choice (colour_views). */
export type ViewChoice = DisplayView & {
  active: boolean;
  /** the colour space the view ends in */
  space?: string;
  output: ViewOutput;
  encoding?: string;
  /** MOGA can draw the working space through it; else why not */
  usable: boolean;
  why?: string;
  /** the conversion's fingerprint: the config's with the working space, the display and the view */
  fingerprint?: string;
};

/** What this computer's preview shows (colour_views, set_monitor_view): a display and view of the project's config,
 * and bypass, which shows MOGA's own output for a while as if no view were chosen, keeping the view to come back to.
 * Kept on this device only, never in the project. */
export type MonitorView = DisplayView & { bypass: boolean };

/** The renders' colour (encode.colour) a view's output can be written as. */
export const VIEW_OUTPUT_COLOURS: Record<ViewOutput, readonly string[]> = { sdr: ['sdr', 'p3'], hdr: ['pq', 'hlg'], 'not-display': [] };

/** What colour_views answers: on a config, every display and view, this device's monitor view and the project's
 * delivery view. */
export type ColourViews =
  | { mode: 'built-in' }
  | {
      mode: 'config';
      working: string;
      /** the config's fingerprint */
      config: string;
      /** every display and view, with what it ends in and whether MOGA can draw through it */
      views: ViewChoice[];
      /** what this computer's preview shows; a view it had that the config no longer has is in `lost` */
      monitor: MonitorView & { lost?: DisplayView };
      /** what the project delivers through, when one is chosen; `problem` when the config no longer has it */
      delivery?: DisplayView & { output?: ViewOutput; problem?: string };
    };

/** A choice that depends on the config and would no longer work with another one (set_project_colour's check). */
export type BrokenSelection = { selection: 'delivery' | 'monitor'; display: string; view: string; why: string };
