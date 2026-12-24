// MOGA's official packs (MOGA Hub, `@moga/`). A pack the engine has in its own format (engine/library/<folder>/) ships
// as a source package of those components (ops/source-packages.ts, version 2 and up), which a project keeps in
// packages/@moga/<folder>/ and its compositions import by name. --stage packs the example project's library folder as
// the 0.x bundle instead (version 1), for projects still drawn by the stage; a pack with no port has only that.
// This packs it into out/packages/, imports it into each project named, and with --publish sends it to MOGA Hub
// as MOGA (a person who runs the Hub signed in with hub_sign_in, or MOGA_HUB_TOKEN for a local Hub).
//   node scripts/official-package.ts <pack> [--stage] [--no-covers] [--version 2.0.0] [--publish] [project…]
// Each component builds alone with its own copy of the pack's shared file (motion.ts, kinetic.ts, cover.ts, ui.ts), so the copies must
// stay the same: this refuses to pack when they differ.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { actAsMoga, publish as publishToHub } from '../ops/hub.ts';
import { Project } from '../ops/project.ts';
import { importSource, packSource } from '../ops/source-packages.ts';
import { layerCovers } from './source-covers.ts';
import { setItemCover } from '../ops/hub-covers.ts';
import { fit } from '../ops/item-covers.ts';

process.env.MOGA_JSON_STAGE ??= '1'; // an example still in JSON renders its footage on the JSON stage

/** cover: a picture in dir for the Hub card (hub_cover), in place of the first component's packed covers. renders:
 * media the pack carries that are made, not kept in Git: composition → the file under dir it renders to (rendered
 * before packing when the file is not there yet). */
export type Pack = {
  dir: string;
  shared: string;
  folder: string;
  name: string;
  title: string;
  description: string;
  /** What the Marketplace finds it by (ops/tags.ts): words other official packs share, so they show as hot tags. */
  tags: string[];
  cover?: string;
  renders?: Record<string, string>;
};

export const PACKS: Record<string, Pack> = {
  motion: {
    dir: 'examples/motion',
    shared: 'motion.ts',
    folder: 'motion',
    name: '@moga/motion',
    tags: ['title', 'lower-third', 'captions', 'end-card'],
    title: 'Motion components',
    description:
      'Title card, lower third, list reveal, quote, end card and subtitles: each one element with its craft built in (reading-time holds, staggered entrances, fast exits) and a few props to keyframe, with the guide that teaches an agent to use them.',
  },
  'kinetic-type': {
    dir: 'examples/kinetic-type',
    shared: 'kinetic.ts',
    folder: 'kinetic-type',
    name: '@moga/kinetic-type',
    tags: ['title', 'kinetic-type', 'typewriter', 'captions'],
    title: 'Kinetic type',
    description:
      'Headlines that move: one line with six entrances (pop, slam, rise, blur-in, tracking, flip), a typewriter (plain, search field or terminal), a decode readout, a word that swaps in place, and short-video captions whose keywords pop. Each one element, in Latin or Chinese, with the guide that teaches an agent to use them.',
  },
  transitions: {
    dir: 'examples/transitions',
    shared: 'cover.ts',
    folder: 'transitions',
    name: '@moga/transitions',
    tags: ['transition', 'wipe', 'reveal'],
    title: 'Transitions',
    description:
      "Designed transitions placed across a cut as one element: a panel wipe, an M3 Expressive shape reveal (or iris), a tile dissolve, ink blooming, a light sweep and a whip-pan blur. Each covers on the way in, the shots change underneath, and it uncovers on the way out, in the scheme's own colours and motion-blurred by its own speed, with the guide that teaches an agent to place and time them and to use the slide-show transitions (slide, cover, uncover, cube, flip, split, clock, wipe, zoom-through).",
  },
  'product-ui': {
    dir: 'examples/product-ui',
    shared: 'ui.ts',
    folder: 'product-ui',
    name: '@moga/product-ui',
    tags: ['product-demo', 'device-mockup', 'ui', '3d'],
    title: 'Product UI',
    description:
      "Show a product the way launch films do: a screenshot on a realistic phone, laptop or browser window, or on a phone or laptop in real 3D that turns and floats (three.js), plus a pointer that clicks, a notification, a callout and a spotlight. Devices modelled from scratch, in the scheme's colours, each arriving on its own, with the guide that teaches an agent to frame a screenshot and time the gestures on it.",
  },
  'industrial-ui': {
    dir: 'examples/industrial-ui',
    shared: 'kit.ts',
    folder: 'industrial-ui',
    cover: 'cover.jpg',
    name: '@moga/industrial-ui',
    tags: ['ui', 'dashboard', 'data'],
    title: 'Industrial UI',
    description:
      'A clean industrial sci-fi look for whole films: the screen frame with a running timecode and bar counter, section heads with wide English over bold Chinese, a wordmark, decoding readouts, numbered records and specification rows, hairline tables, cut-corner tiles and buttons, a typed terminal, screenshots as figures, one word as large as the frame, and shutter transitions. Paper and ink with one acid accent in four looks, short mechanical motion, with the guide that teaches an agent to lay out and time a film in it.',
  },
  'data-motion': {
    dir: 'examples/data-motion',
    shared: 'data.ts',
    folder: 'data-motion',
    name: '@moga/data-motion',
    tags: ['data', 'chart', 'counter'],
    title: 'Data motion',
    description:
      "Numbers and charts that move: bars growing one after another, a line drawing itself with a marker reading its tip, a ring filling to a share, a number whose digits spin like slot reels, a before-and-after dumbbell, and a waffle of cells filling in. Each counts to its value as the mark that carries it lands, in the scheme's own colours, with the guide that teaches an agent to pick the chart and time it.",
  },
  callouts: {
    dir: 'examples/callouts',
    shared: 'note.ts',
    folder: 'callouts',
    name: '@moga/callouts',
    tags: ['callout', 'annotation', 'product-demo'],
    title: 'Callouts',
    description:
      "The moments an explainer is built from: a chapter card whose number hits hard, a line whose key words are marked by hand (highlight, underline, circle or strike), a note with a hand-drawn arrow to its target, steps that light up one by one, and a hub with spokes drawing out to what connects to it. In the scheme's own colours, with the guide that teaches an agent to time them against the voice.",
  },
  backgrounds: {
    dir: 'examples/backgrounds',
    shared: 'bg.ts',
    folder: 'backgrounds',
    name: '@moga/backgrounds',
    tags: ['background', 'gradient', 'texture'],
    title: 'Backgrounds',
    description:
      "The ground a shot stands on and the texture over it: a mesh gradient that flows in the scheme's colours, a dot field that breathes and pulses on a beat, light falling across a wall with a sweep that catches it, halftone dots that move like print, and film grain over everything. Drawn on the GPU from time alone, so every render matches, with the guide that teaches an agent to keep the words readable on them.",
  },
  launch: {
    dir: 'examples/launch',
    shared: 'launch.ts',
    folder: 'launch',
    name: '@moga/launch',
    tags: ['launch', 'title', 'product-demo'],
    title: 'Launch',
    description:
      "The beats of a launch film as whole scenes: a split-flap countdown, a logo traced by a pen and flooded with colour, a claim slammed out phrase by phrase, a name landing like an airport board, and an address typed into a bar and clicked. In the scheme's own colours, with the guide that teaches an agent to order them and put them on the music.",
  },
  footage: {
    dir: 'examples/footage',
    shared: 'shader.ts',
    folder: 'footage',
    cover: 'cover.jpg',
    name: '@moga/footage',
    tags: ['video', 'b-roll'],
    title: 'Footage',
    description:
      'Ten-second B-roll loops at 1080p that join without a seam: iridescent glass blobs, chrome rings turning through each other, leaf shadows swaying on a sunlit wall, sunlight on a pool floor, window light gliding over paper, and night bokeh. Rendered by MOGA, free to use anywhere, with the guide that teaches an agent which clip suits a shot and how to keep words readable on it.',
    renders: Object.fromEntries(
      ['glass-blobs', 'chrome-rings', 'leaf-shadows', 'water-caustics', 'paper-light', 'bokeh-night'].map((c) => [c, `media/footage/${c}.mp4`]),
    ),
  },
};

/** Packs that ship only from their port (engine/library/<folder>), with no 0.x bundle of their own: `dir` is where their
 * stage version lives, for reference. */
Object.assign(PACKS, {
  components: {
    dir: 'examples/components',
    shared: 'shapes.ts',
    folder: 'components',
    name: '@moga/ui-motion',
    tags: ['ui', 'dashboard', 'product-demo'],
    title: 'UI motion',
    description:
      'Interface pieces moved by M3 Expressive springs: a stat tile that springs in while its number counts up and its bar fills, a list whose rows enter one after another and whose selection moves on a spring, a navigation pill whose indicator stretches as it travels between tabs, and M3 Expressive shapes that morph on a beat or on a keyframed step.',
  },
  m3e: {
    dir: 'packages/m3e/m3e-shape',
    shared: 'shapes.ts',
    folder: 'm3e',
    name: '@moga/m3e-shapes',
    tags: ['shape', 'm3e', 'material'],
    title: 'M3 Expressive shapes',
    description:
      "The 26 shapes of Material 3 Expressive as layers of their own (circle, cookie, clover, flower, heart, burst, gem, sunny and the rest), each an outline in the scheme's colour at any size, ready to morph into another with <Morph>.",
  },
  'm3e-ui': {
    dir: 'packages/m3e',
    shared: 'm3e.ts',
    folder: 'm3e-ui',
    name: '@moga/m3e-ui',
    tags: ['ui', 'm3e', 'material', 'product-demo'],
    title: 'M3 Expressive UI',
    description:
      'Material 3 Expressive controls as layers for product films: buttons and icon buttons in five sizes that squish when pressed and morph when toggled, chips that grow a check, a segmented list whose selected row rounds out, a text field whose label floats as the value types in, the morphing loading indicator, a morphing shape, and the Lucide icons they draw. Each plays its own short demo, and every state is a parameter to keyframe.',
  },
} satisfies Record<string, Pack>);

/** The settings the pack's footage renders with: H.264 at CRF 20, a keyframe every 2 s (so a cut into it decodes fast). */
export const FOOTAGE_ENCODE = { crf: 20, preset: 'slow', keyframe: 2 };

const REPO = path.resolve(import.meta.dirname, '..');

/** The component folders whose copy of the shared file differs from the first one's (empty: all the same). */
export function differingCopies(pack: Pack): string[] {
  const comps = path.join(REPO, pack.dir, 'components');
  const copies = fs.readdirSync(comps).map((t) => [t, fs.readFileSync(path.join(comps, t, pack.shared), 'utf8')] as const);
  return copies.filter(([, text]) => text !== copies[0]![1]).map(([t]) => t);
}

export async function officialPackage(id: string, argv: string[]) {
  const pack = PACKS[id];
  if (!pack) throw new Error(`unknown pack ${id}: ${Object.keys(PACKS).join(', ')}`);
  const args = [...argv];
  const flag = (name: string) => {
    const i = args.indexOf(name);
    if (i < 0) return undefined;
    const v = args[i + 1];
    args.splice(i, v && !v.startsWith('--') ? 2 : 1);
    return v && !v.startsWith('--') ? v : 'true';
  };
  const stage = flag('--stage') === 'true';
  const port = path.join(REPO, 'engine/library', pack.folder);
  const source = !stage && fs.existsSync(port);
  const version = flag('--version') ?? (source ? '2.0.0' : '1.0.0');
  const publish = flag('--publish') === 'true';
  const covers = flag('--no-covers') !== 'true';
  if (source) return sourcePackage(pack, port, version, publish, args, { covers });
  const differ = differingCopies(pack);
  if (differ.length) throw new Error(`${pack.shared} differs in ${differ.join(', ')}: copy one over the others`);

  const meta = { folder: pack.folder, version, name: pack.name, title: pack.title, description: pack.description, tags: pack.tags };
  const SRC = path.join(REPO, pack.dir);
  const OUT = path.join(REPO, 'out/packages');
  // pack from a copy, so the covers it renders land outside the example
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `moga-${id}-`));
  // (only the example's own out folder: a component named out-… or outline-… still goes)
  const skip = path.join(SRC, 'out');
  fs.cpSync(SRC, scratch, { recursive: true, filter: (s) => s !== skip && !s.startsWith(skip + path.sep) });
  const packer = createContext(scratch);
  for (const [composition, out] of Object.entries(pack.renders ?? {})) {
    if (fs.existsSync(path.join(scratch, out))) continue;
    console.log(`rendering ${composition} → ${out}`);
    await registry.run('render', { composition, out, workers: 4, encode: FOOTAGE_ENCODE }, packer);
  }
  let file: string;
  if (publish) {
    // as MOGA: the person who runs the Hub signed in here acts for it (or the token, on a local Hub)
    actAsMoga();
    const cover = pack.cover ? { cover: path.join(SRC, pack.cover) } : {};
    const r = (await registry.run('hub_publish', { ...meta, ...cover }, packer)) as { name: string; version: string; file: string };
    file = path.resolve(scratch, r.file);
    console.log(`published ${r.name}@${r.version}`);
  } else file = path.resolve(scratch, ((await registry.run('pack_folder', meta, packer)) as { file: string }).file);
  await packer.renderer.close();
  fs.mkdirSync(OUT, { recursive: true });
  const kept = path.join(OUT, path.basename(file));
  fs.copyFileSync(file, kept);
  fs.rmSync(scratch, { recursive: true, force: true });
  console.log(`packed ${path.relative(REPO, kept)}`);

  for (const dir of args) {
    const ctx = createContext(path.resolve(dir));
    const r = (await registry.run('import_package', { path: kept, replace: true }, ctx)) as Record<string, unknown>;
    console.log(`${dir}: ${JSON.stringify(r.items ?? r.status ?? 'imported')}`);
    await ctx.renderer.close();
  }
}

/** The pack as a source package of its port's components (a generator's folder stays out) with the engine's covers
 * of them, kept in out/packages/,
 * published with --publish and imported into each project named. */
export async function sourcePackage(pack: Pack, dir: string, version: string, publish: boolean, projects: string[], o: { covers?: boolean } = {}) {
  const meta = { name: pack.name, version, title: pack.title, description: pack.description, tags: pack.tags };
  // its covers, drawn by the engine from what is packed (--no-covers: none)
  const components = packSource(dir, meta, { skip: ['generate'] }).manifest.components;
  const covers = o.covers ? layerCovers(dir, components, pack.name) : undefined;
  const previews = covers?.pack ?? {};
  const { bytes, manifest } = packSource(dir, meta, { skip: ['generate'], previews });
  const OUT = path.join(REPO, 'out/packages');
  fs.mkdirSync(OUT, { recursive: true });
  const kept = path.join(OUT, `${pack.name.replace(/^@/, '').replace('/', '-')}-${version}.mogapkg`);
  fs.writeFileSync(kept, bytes);
  console.log(`packed ${path.relative(REPO, kept)}: ${manifest.components.length} components`);
  if (publish) {
    actAsMoga();
    const r = await publishToHub(bytes);
    console.log(`published ${r.name}@${r.version}`);
    // each layer's own cover on its card, so a pack's layers are told apart (docs/decisions/hub.md#shared-layers)
    for (const [layer, files] of Object.entries(covers?.layers ?? {}))
      for (const [file, png] of Object.entries(files)) await setItemCover(manifest.hash, 'layer', layer, file === 'dark.png' ? 'dark' : 'light', fit(png));
  }
  for (const project of projects) {
    const r = importSource(new Project(path.resolve(project)), bytes, { replace: true });
    console.log(`${project}: ${r.already ? 'already' : 'imported'} ${r.folder}`);
  }
  return kept;
}

if (import.meta.filename === process.argv[1]) {
  const [id, ...rest] = process.argv.slice(2);
  await officialPackage(id ?? '', rest);
}
