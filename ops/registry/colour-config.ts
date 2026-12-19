// Colour configurations (FR1, docs/decisions/colour.md#ocio): an OpenColorIO config read and checked, and colours
// converted between two of its spaces, headless, by the engine's own evaluation. Part of the operation registry (DP6):
// ops/registry/files.ts lists these beside interpret_media. The first two take a config by its path and change nothing;
// the rest choose the project's own (ops/project-colour.ts).
import { rpcOperation, type Operation } from '../operation.ts';
import { configFile, convertColour, inspectColourConfig } from '../colour-config.ts';
import { relPath } from '../rel.ts';
import { liveBring } from '../live-sync.ts';
import { projectColour, resetProjectColour, setProjectColour } from '../project-colour.ts';
import { checkCstUses } from './cst-uses.ts';
import { colourViews, setDeliveryView, setMonitorView } from '../colour-views.ts';
import { bundle, viewConvert } from '../colour-config.ts';

const CONFIG = {
  type: 'string',
  description: 'The config: a .ocio file, or a folder holding config.ocio; a path in the project or an absolute one',
} as const;

export const COLOUR_CONFIG_OPERATIONS: Operation[] = [
  {
    name: 'inspect_colour_config',
    fr: 'FR1',
    description:
      "Read an OpenColorIO colour configuration (a .ocio file with the LUTs it names) the way MOGA's engine uses it, and list what it offers: name, version, colour spaces (name, aliases, family, encoding, scene or display reference, data or not, and usable: whether MOGA can convert to and from it, with why when not; input: whether MOGA can read media in it, which a camera's space that only converts to the reference is without being usable), roles, displays with their views, view transforms, looks, the files it uses with their size, and its fingerprint (XXH3-128 of the config and every file it uses: the same bytes give the same fingerprint on any machine). The config and its files are one bundle: a file it names is looked for only in its own folder and below, along its search_path, and an environment variable only among those it defines. A missing file, a path that is absolute or climbs out of the folder, an undefined $VARIABLE or a LUT that does not read fails with the file it is about. MOGA reads profile versions 1 and 2.0 to 2.6, and evaluates matrix, exponent, exponent-with-linear, log, log-affine, log-camera, CDL, range, group and colour-space transforms, the built-in transforms the Academy's ACES configs use (camera curves and gamuts, ACEScc/ACEScct, ADX, PQ, HLG and display encodings, the ACES 1.3 gamut compression, the ACES 2.0 output transforms) and .cube and .spi1d LUTs; a space that needs anything else (an ACES 1 output transform, a fixed-function transform, a .clf LUT, a 3D LUT used inverted) is listed with usable false. Reads only: the project is not changed.",
    input: { type: 'object', required: ['config'], properties: { config: CONFIG } },
    positional: ['config'],
    run: async (ctx, i) => {
      const file = configFile(ctx.project.dir, String(i.config));
      return { path: relPath(ctx.project.dir, file), ...(await inspectColourConfig(file)) };
    },
  },
  {
    name: 'convert_colour',
    fr: 'FR1',
    description:
      "Convert colours from one colour space of an OpenColorIO configuration to another with MOGA's own evaluation, headless, as the engine will (from and to: a space's name, an alias or a role such as scene_linear; without regard to case). Instead of to, display and view convert to what that display shows through that view (its looks, its view transform and the display's colour space, as OpenColorIO's DisplayViewTransform), as a monitor or delivery view does, and answer output: sdr, hdr or not-display. pixels: [r, g, b] or [r, g, b, a] each, in the from space's own values (negative and over 1 kept); alpha says whether colour is straight (default) or premultiplied, which is divided out before the conversion and multiplied back after (a pixel with alpha 0 keeps its colour). Alpha itself never changes. A data space at either end converts nothing (identity true). Between a scene-referred and a display-referred space it goes through the config's default view transform. Answers the pixels as given, the spaces' own names, the conversion's fingerprint (the config's with the two spaces: it changes when the config, a LUT it uses or either space does) and the config's fingerprint. Fails as inspect_colour_config does, and when a space is unknown or not usable. Reads only.",
    input: {
      type: 'object',
      required: ['config', 'from', 'pixels'],
      properties: {
        config: CONFIG,
        from: { type: 'string', description: 'The colour space the pixels are in: a name, an alias or a role' },
        to: { type: 'string', description: 'The colour space to convert them to (or display and view)' },
        display: { type: 'string', description: 'Instead of to: a display of the config (with view)' },
        view: { type: 'string', description: 'With display: one of its views' },
        pixels: {
          type: 'array',
          minItems: 1,
          maxItems: 65536,
          items: { type: 'array', minItems: 3, maxItems: 4, items: { type: 'number' } },
          description: 'Colours as [r, g, b] or [r, g, b, a], e.g. [[0.18, 0.18, 0.18], [1, 0, 0, 0.5]]',
        },
        alpha: { type: 'string', enum: ['straight', 'premultiplied'], default: 'straight' },
      },
    },
    positional: ['config', 'from', 'to'],
    run: async (ctx, i) => {
      const file = configFile(ctx.project.dir, String(i.config));
      const given = i.pixels as number[][];
      const flat = given.flatMap((p) => [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]);
      const alpha = i.alpha === 'premultiplied' ? 'premultiplied' : 'straight';
      const viewed = i.display !== undefined || i.view !== undefined;
      if (viewed === (i.to !== undefined) || (viewed && (i.display === undefined || i.view === undefined)))
        throw new Error('convert_colour takes to, or display and view');
      const r = viewed
        ? await viewConvert(await bundle(file), String(i.from), String(i.display), String(i.view), flat, alpha)
        : await convertColour(file, String(i.from), String(i.to), flat, alpha);
      const pixels = given.map((p, n) => r.pixels.slice(n * 4, n * 4 + p.length));
      return {
        from: r.from,
        to: r.to,
        ...('output' in r ? { display: String(i.display), view: String(i.view), output: r.output } : {}),
        identity: r.identity,
        fingerprint: r.fingerprint,
        config: r.config,
        pixels,
      };
    },
  },
  rpcOperation('project_colour', {
    fr: 'FR1',
    description:
      "How this project manages colour. mode built-in: MOGA's own colour management (no config chosen; every project starts here and nothing is written for it). mode config: the OpenColorIO config it keeps its own copy of (config: the copy's .ocio under media/colour/, name, version, description, fingerprint), its working space (working, and workingSpace: the space's own name, fromEngine and toEngine, the 3×3 matrices between its linear RGB and the engine's linear BT.709, and anchor, the space its aces_interchange role names), choices: every colour space with ok and, when it cannot be the working space, why (a working space must be scene-referred linear light), and inputs: the spaces a video or picture can be read in (interpret_media ocio:<space>, a layer's cstSource), with their family and usable (it converts both ways, so a layer's cstTarget can name it). When the copy no longer reads (a file missing, perhaps still syncing) or the working space no longer works, problem says what and recovery what to do. Reads only.",
    run: (ctx) => projectColour(ctx.project, (rel) => liveBring(ctx.project.dir, rel)),
  }),
  rpcOperation('set_project_colour', {
    fr: 'FR1',
    writes: true,
    idempotent: true,
    description:
      "Choose this project's OpenColorIO config, its working space, or both, so every computer that opens the project converts its colours the same way. config: a .ocio file or a folder holding config.ocio (in the project or an absolute path), or files and name: the folder sent whole. It is read and checked as inspect_colour_config does, then copied with every file it uses into media/colour/<its folder's name>/, which syncs and saves with the project; a config already under media/colour/ is used where it is. Choosing another config replaces the one before, and removes its copy. working: the working space, a name, alias or role (default: the working space chosen before, else the config's scene_linear role); it must be scene-referred linear light the config ties to its ACES2065-1 through the aces_interchange role. Everything is checked before anything is written: a config that does not read, or a working space that cannot be one, changes nothing and says the spaces that can; so does one that cannot draw the project's delivery view (colour/breaks_delivery, with the selections it breaks), unless release: true lets that view go. This device's monitor view, when the new config lacks it, goes back to the config's default; what was let go is answered as released. The engine composites, grades and blends in the working space's primaries (docs/decisions/colour.md#working-space-ocio). Returns what project_colour returns. A layer's colour space transform that names a space of the configuration (cstSource or cstTarget \"ocio:<name>\") must find it, usable, in the new config: otherwise nothing is written and the error (ocio/cst-space) lists every such layer, its file, attribute and why.",
    positional: ['config'],
    run: (ctx, i) => setProjectColour(ctx.project, i, (info) => checkCstUses(ctx.project.dir, info)),
  }),
  rpcOperation('reset_project_colour', {
    fr: 'FR1',
    writes: true,
    idempotent: true,
    destructive: true,
    description:
      "Go back to MOGA's built-in colour management: the project's colour setting is removed from moga.json and its copy of the config (media/colour/<folder>/) is deleted. Media, their colour interpretations and every element's own edits stay as they are. Returns { mode: 'built-in' }.",
    run: (ctx) => resetProjectColour(ctx.project),
  }),
  rpcOperation('colour_views', {
    fr: 'FR1',
    description:
      "The displays and views of this project's colour configuration, and the two choices made from them, which never touch each other (docs/decisions/colour.md#views). views: each display and view with active (the config lists it among its active ones), space (the colour space it ends in), output (sdr or hdr code values for a screen, or not-display: linear light, a log curve or data), usable and why not, and its fingerprint. monitor: what this computer's preview shows, kept on this device only and never in the project (display, view, bypass: MOGA's own output shown for a while; lost: a view it had that the config no longer has). delivery: the view renders, stills, look and covers are written through, kept in moga.json so every computer delivers the same (absent: MOGA's own output, as without a config; problem when the config no longer has it). On MOGA's built-in colour management: { mode: 'built-in' }. Reads only.",
    run: (ctx) => colourViews(ctx.project, (rel) => liveBring(ctx.project.dir, rel)),
  }),
  rpcOperation('set_monitor_view', {
    fr: 'FR1',
    writes: true,
    idempotent: true,
    description:
      "Choose what this computer's preview of the project shows: display and view of its colour configuration (see colour_views), and bypass: true to show MOGA's own output for a while (false to go back to the view). Kept in this device's MOGA home, never in the project: renders, stills, look and covers do not change, and another computer keeps its own. A render can match it with view: monitor. Returns what colour_views returns.",
    run: (ctx, i) => setMonitorView(ctx.project, i),
  }),
  rpcOperation('set_delivery_view', {
    fr: 'FR1',
    writes: true,
    idempotent: true,
    description:
      "Choose the display and view this project is delivered through: every render, still, look and library cover is drawn from the working space through it, once, after compositing, on any computer (kept in moga.json colour.delivery). The view must end in code values for an SDR display (written as encode.colour sdr or p3) or an HDR one (pq or hlg); one that ends in linear light, a log curve or data is refused (colour/view_not_display). none: true goes back to MOGA's own output (section 2 of docs/decisions/colour.md). This device's monitor view is not changed. Returns what colour_views returns.",
    run: (ctx, i) => setDeliveryView(ctx.project, i),
  }),
];
