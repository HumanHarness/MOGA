// Colour configurations (FR1, docs/decisions/colour.md#ocio): an OpenColorIO config read and checked, and colours
// converted between two of its spaces, headless, by the engine's own evaluation. Part of the operation registry (DP6):
// ops/registry/files.ts lists these beside interpret_media. Neither changes the project.
import type { Operation } from '../operation.ts';
import { configFile, convertColour, inspectColourConfig } from '../colour-config.ts';
import { relPath } from '../rel.ts';

const CONFIG = {
  type: 'string',
  description: 'The config: a .ocio file, or a folder holding config.ocio; a path in the project or an absolute one',
} as const;

export const COLOUR_CONFIG_OPERATIONS: Operation[] = [
  {
    name: 'inspect_colour_config',
    fr: 'FR1',
    description:
      "Read an OpenColorIO colour configuration (a .ocio file with the LUTs it names) the way MOGA's engine uses it, and list what it offers: name, version, colour spaces (name, aliases, family, encoding, scene or display reference, data or not, and usable: whether MOGA can convert to and from it, with why when not), roles, displays with their views, view transforms, looks, the files it uses with their size, and its fingerprint (XXH3-128 of the config and every file it uses: the same bytes give the same fingerprint on any machine). The config and its files are one bundle: a file it names is looked for only in its own folder and below, along its search_path, and an environment variable only among those it defines. A missing file, a path that is absolute or climbs out of the folder, an undefined $VARIABLE or a LUT that does not read fails with the file it is about. MOGA reads profile versions 1 and 2.0 to 2.5, and evaluates matrix, exponent, exponent-with-linear, log, log-affine, log-camera, CDL, range, group and colour-space transforms and .cube and .spi1d LUTs; a space that needs anything else (a built-in or fixed-function transform, a .clf LUT, a 3D LUT used inverted) is listed with usable false. Reads only: the project is not changed.",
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
      "Convert colours from one colour space of an OpenColorIO configuration to another with MOGA's own evaluation, headless, as the engine will (from and to: a space's name, an alias or a role such as scene_linear; without regard to case). pixels: [r, g, b] or [r, g, b, a] each, in the from space's own values (negative and over 1 kept); alpha says whether colour is straight (default) or premultiplied, which is divided out before the conversion and multiplied back after (a pixel with alpha 0 keeps its colour). Alpha itself never changes. A data space at either end converts nothing (identity true). Between a scene-referred and a display-referred space it goes through the config's default view transform. Answers the pixels as given, the spaces' own names, the conversion's fingerprint (the config's with the two spaces: it changes when the config, a LUT it uses or either space does) and the config's fingerprint. Fails as inspect_colour_config does, and when a space is unknown or not usable. Reads only.",
    input: {
      type: 'object',
      required: ['config', 'from', 'to', 'pixels'],
      properties: {
        config: CONFIG,
        from: { type: 'string', description: 'The colour space the pixels are in: a name, an alias or a role' },
        to: { type: 'string', description: 'The colour space to convert them to' },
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
      const r = await convertColour(file, String(i.from), String(i.to), flat, i.alpha === 'premultiplied' ? 'premultiplied' : 'straight');
      const pixels = given.map((p, n) => r.pixels.slice(n * 4, n * 4 + p.length));
      return { from: r.from, to: r.to, identity: r.identity, fingerprint: r.fingerprint, config: r.config, pixels };
    },
  },
];
