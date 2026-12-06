// MOGA's colour-look packs (MOGA Hub, `@moga/`): open-licensed 3D LUTs an adjustment element grades through
// (docs/decisions/grading.md). Nothing here is made by MOGA: each pack takes its looks from a published source, keeps
// its licence and credits it in the pack's description and in every .cube file's header.
//   node scripts/looks-packages.ts [pack…] [--version 1.0.0] [--publish]
// Downloads the sources once into out/looks/src, converts each look to a 33³ .cube (a RawTherapee Hald CLUT is
// sampled trilinearly from its 144³ grid), files them in a library folder of a scratch project, draws a cover (each
// look applied to the sample photos, core/grade.ts) and packs the folder (pack_folder), or publishes it (hub_publish).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { PNG } from 'pngjs';
import { NEUTRAL, gradePixel, parseCube, type Cube } from '../core/grade.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { actAsMoga } from '../ops/hub.ts';

type Source = { id: string; url: string; title: string; credit: string; license: string; licenseUrl: string };
type Look = { name: string; title: string; from: string };
type Pack = { name: string; title: string; folder: string; description: string; source: Source; looks: Look[] };

const RAWTHERAPEE: Source = {
  id: 'rawtherapee',
  url: 'http://rawtherapee.com/shared/HaldCLUT.zip',
  title: 'RawTherapee Film Simulation Collection (2015-09-20)',
  credit: 'Pat David, Pavlov Dmitry and Michael Ezra',
  license: 'CC-BY-SA-4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
};
const SLAY: Source = {
  id: 'slay',
  url: 'https://raw.githubusercontent.com/slaycamera/luts/main/luts/',
  title: 'slay LUTs',
  credit: 'slay (slaycamera.com)',
  license: 'CC-BY-4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
};
const TRADEMARKS = 'Film names say which stock a look approximates; they belong to their owners, who do not make or endorse these looks.';
const hald = (name: string, title: string, file: string): Look => ({ name, title, from: `HaldCLUT/${file}.png` });

export const PACKS: Record<string, Pack> = {
  'film-color': {
    name: '@moga/film-color',
    title: 'Colour film looks',
    folder: 'film-color',
    source: RAWTHERAPEE,
    description: `Eleven colour negative and slide film looks for an adjustment element: Portra, Ektar, Kodachrome, Ektachrome, Fuji 400H, Velvia, Provia, Superia, Agfa Vista. From the RawTherapee Film Simulation Collection by Pat David, Pavlov Dmitry and Michael Ezra, CC BY-SA 4.0, as 33³ .cube LUTs. ${TRADEMARKS}`,
    looks: [
      hald('portra-160', 'Portra 160', 'Color/Kodak/Kodak Portra 160 2'),
      hald('portra-400', 'Portra 400', 'Color/Kodak/Kodak Portra 400 2'),
      hald('portra-800', 'Portra 800', 'Color/Kodak/Kodak Portra 800 2'),
      hald('ektar-100', 'Ektar 100', 'Color/Kodak/Kodak Ektar 100'),
      hald('kodachrome-64', 'Kodachrome 64', 'Color/Kodak/Kodak Kodachrome 64'),
      hald('ektachrome-100-vs', 'Ektachrome 100 VS', 'Color/Kodak/Kodak Ektachrome 100 VS'),
      hald('fuji-400h', 'Fuji 400H', 'Color/Fuji/Fuji 400H 2'),
      hald('velvia-50', 'Velvia 50', 'Color/Fuji/Fuji Velvia 50'),
      hald('provia-100f', 'Provia 100F', 'Color/Fuji/Fuji Provia 100F'),
      hald('superia-400', 'Superia 400', 'Color/Fuji/Fuji Superia 400 2'),
      hald('agfa-vista-200', 'Agfa Vista 200', 'Color/Agfa/Agfa Vista 200'),
    ],
  },
  'film-mono': {
    name: '@moga/film-mono',
    title: 'Black and white film looks',
    folder: 'film-mono',
    source: RAWTHERAPEE,
    description: `Six black and white film looks for an adjustment element: Tri-X, T-Max, HP5, Delta 100, Acros, APX. From the RawTherapee Film Simulation Collection by Pat David, Pavlov Dmitry and Michael Ezra, CC BY-SA 4.0, as 33³ .cube LUTs. ${TRADEMARKS}`,
    looks: [
      hald('tri-x-400', 'Tri-X 400', 'Black-and-White/Kodak/Kodak TRI-X 400 2'),
      hald('t-max-100', 'T-Max 100', 'Black-and-White/Kodak/Kodak T-Max 100'),
      hald('hp5-plus-400', 'HP5 Plus 400', 'Black-and-White/Ilford/Ilford HP5 Plus 400'),
      hald('delta-100', 'Delta 100', 'Black-and-White/Ilford/Ilford Delta 100'),
      hald('neopan-acros-100', 'Neopan Acros 100', 'Black-and-White/Fuji/Fuji Neopan Acros 100'),
      hald('apx-100', 'APX 100', 'Black-and-White/Agfa/Agfa APX 100'),
    ],
  },
  'creative-looks': {
    name: '@moga/creative-looks',
    title: 'Creative looks',
    folder: 'creative-looks',
    source: RAWTHERAPEE,
    description:
      'Eleven creative grades for an adjustment element: teal and orange, bleach bypass, crisp warm and winter, late sunset, moonlight, night from day, soft warming, fall colours, candlelight, smoky. From the RawTherapee Film Simulation Collection (CreativePack-1) by Pat David, Pavlov Dmitry and Michael Ezra, CC BY-SA 4.0, as 33³ .cube LUTs.',
    looks: [
      hald('teal-orange', 'Teal and orange', 'Color/CreativePack-1/TealOrange'),
      hald('bleach-bypass', 'Bleach bypass', 'Color/CreativePack-1/BleachBypass1'),
      hald('crisp-warm', 'Crisp warm', 'Color/CreativePack-1/CrispWarm'),
      hald('crisp-winter', 'Crisp winter', 'Color/CreativePack-1/CrispWinter'),
      hald('late-sunset', 'Late sunset', 'Color/CreativePack-1/LateSunset'),
      hald('moonlight', 'Moonlight', 'Color/CreativePack-1/Moonlight'),
      hald('night-from-day', 'Night from day', 'Color/CreativePack-1/NightFromDay'),
      hald('soft-warming', 'Soft warming', 'Color/CreativePack-1/SoftWarming'),
      hald('fall-colors', 'Fall colours', 'Color/CreativePack-1/FallColors'),
      hald('candlelight', 'Candlelight', 'Color/CreativePack-1/CandleLight'),
      hald('smokey', 'Smoky', 'Color/CreativePack-1/Smokey'),
    ],
  },
  'slay-looks': {
    name: '@moga/slay-looks',
    title: 'slay cinematic looks',
    folder: 'slay-looks',
    source: SLAY,
    description:
      'Five cinematic grades for an adjustment element: amber golden hour, matte film fade, neon night, classic filmic, soft portrait. By slay (slaycamera.com), CC BY 4.0, as their own 33³ .cube LUTs.',
    looks: [
      { name: 'slay-amber', title: 'Amber', from: 'slay-01-amber.cube' },
      { name: 'slay-fade', title: 'Fade', from: 'slay-02-fade.cube' },
      { name: 'slay-neon', title: 'Neon', from: 'slay-03-neon.cube' },
      { name: 'slay-film', title: 'Film', from: 'slay-04-film.cube' },
      { name: 'slay-portrait', title: 'Portrait', from: 'slay-05-portrait.cube' },
    ],
  },
};

const REPO = path.resolve(import.meta.dirname, '..');
const SRC = path.join(REPO, 'out/looks/src');
const N = 33;

async function download(url: string, to: string): Promise<void> {
  if (fs.existsSync(to)) return;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(`${to}.part`, new Uint8Array(await r.arrayBuffer()));
  fs.renameSync(`${to}.part`, to);
}

/** A Hald CLUT picture from the RawTherapee collection as a 3D LUT of its own size (level 12: 144³), red fastest. */
function readHald(file: string): Cube {
  const b = unzipSync(new Uint8Array(fs.readFileSync(path.join(SRC, 'HaldCLUT.zip'))), { filter: (f) => f.name === file })[file];
  if (!b) throw new Error(`${file} is not in the RawTherapee collection`);
  const png = PNG.sync.read(Buffer.from(b));
  const size = Math.round(Math.cbrt(png.width * png.height));
  const data = new Float32Array(size ** 3 * 3);
  for (let i = 0; i < size ** 3; i++) for (let k = 0; k < 3; k++) data[i * 3 + k] = png.data[i * 4 + k] / 255;
  return { size, data, min: [0, 0, 0], max: [1, 1, 1] };
}

const num = (v: number) => {
  const s = v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
};

/** A look resampled to N³ through the same trilinear lookup the shader does (gradePixel with a neutral grade). */
function toCube(lut: Cube, title: string, notes: string[]): string {
  const rows = [`TITLE "${title}"`, ...notes.map((n) => `# ${n}`), `LUT_3D_SIZE ${N}`];
  for (let b = 0; b < N; b++)
    for (let g = 0; g < N; g++)
      for (let r = 0; r < N; r++)
        rows.push(
          gradePixel([r / (N - 1), g / (N - 1), b / (N - 1)], NEUTRAL, 1, lut)
            .map(num)
            .join(' '),
        );
  return rows.join('\n') + '\n';
}

async function lookText(pack: Pack, look: Look): Promise<string> {
  const s = pack.source;
  const notes = [`${look.title}: ${s.title}, by ${s.credit}.`, `Licence: ${s.license} (${s.licenseUrl}). Packed for MOGA as ${pack.name}.`];
  if (s.id === 'rawtherapee') {
    await download(s.url, path.join(SRC, 'HaldCLUT.zip'));
    return toCube(readHald(look.from), look.title, notes);
  }
  const f = path.join(SRC, s.id, look.from);
  await download(s.url + look.from, f);
  const own = fs.readFileSync(f, 'utf8');
  parseCube(own);
  // their file as it is, with the credit and licence said first
  return `${notes.map((n) => `# ${n}`).join('\n')}\n${own}`;
}

/** The sample photos as RGB, each w×h. */
function photos(w: number, h: number): Uint8Array[] {
  return ['street', 'coffee', 'postcard'].map(
    (n) =>
      new Uint8Array(
        execFileSync(
          'ffmpeg',
          [
            '-v',
            'error',
            '-i',
            path.join(REPO, 'examples/sample/media', `${n}.webp`),
            '-vf',
            `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`,
            '-f',
            'rawvideo',
            '-pix_fmt',
            'rgb24',
            '-',
          ],
          { maxBuffer: 1 << 26 },
        ),
      ),
  );
}

/** A card cover: each look applied to a sample photo, in a grid on a dark ground. */
function cover(texts: string[]): Buffer {
  const cols = texts.length <= 6 ? 3 : 4;
  const rows = Math.ceil(texts.length / cols);
  const W = 1280,
    pad = 12,
    tw = Math.floor((W - pad * (cols + 1)) / cols),
    th = Math.round((tw * 9) / 16),
    H = pad + rows * (th + pad);
  const png = new PNG({ width: W, height: H });
  for (let i = 0; i < W * H; i++) png.data.set([23, 21, 19, 255], i * 4);
  const pics = photos(tw, th);
  texts.forEach((text, k) => {
    const lut = parseCube(text);
    const pic = pics[k % pics.length];
    const x0 = pad + (k % cols) * (tw + pad),
      y0 = pad + Math.floor(k / cols) * (th + pad);
    for (let y = 0; y < th; y++)
      for (let x = 0; x < tw; x++) {
        const i = (y * tw + x) * 3;
        const out = gradePixel([pic[i] / 255, pic[i + 1] / 255, pic[i + 2] / 255], NEUTRAL, 1, lut);
        png.data.set([...out.map((v) => Math.round(v * 255)), 255], ((y0 + y) * W + x0 + x) * 4);
      }
  });
  return PNG.sync.write(png);
}

export async function looksPackage(id: string, o: { version: string; publish: boolean }) {
  if (o.publish && process.env.MOGA_HUB_TOKEN) actAsMoga();
  const pack = PACKS[id];
  if (!pack) throw new Error(`unknown pack ${id}: ${Object.keys(PACKS).join(', ')}`);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `moga-${id}-`));
  fs.cpSync(path.join(REPO, 'examples/sample'), scratch, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) && !s.includes(`${path.sep}media`) });
  const ctx = createContext(scratch);
  const texts: string[] = [];
  for (const look of pack.looks) {
    const text = await lookText(pack, look);
    const f = path.join(scratch, 'media', 'luts', `${look.name}.cube`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
    texts.push(text);
  }
  await registry.run('move_to_folder', { folder: pack.folder, items: pack.looks.map((l) => ({ kind: 'media', name: `media/luts/${l.name}.cube` })) }, ctx);
  const OUT = path.join(REPO, 'out/looks');
  fs.mkdirSync(OUT, { recursive: true });
  const coverFile = path.join(OUT, `${id}-cover.png`);
  fs.writeFileSync(coverFile, cover(texts));
  const meta = { folder: pack.folder, version: o.version, name: pack.name, title: pack.title, description: pack.description, license: pack.source.license };
  const r = (await registry.run(o.publish ? 'hub_publish' : 'pack_folder', o.publish ? { ...meta, cover: coverFile } : meta, ctx)) as {
    file: string;
    name?: string;
    version?: string;
  };
  const kept = path.join(OUT, path.basename(r.file));
  fs.copyFileSync(path.resolve(scratch, r.file), kept);
  await ctx.renderer.close();
  fs.rmSync(scratch, { recursive: true, force: true });
  console.log(
    `${o.publish ? 'published' : 'packed'} ${pack.name}@${o.version}: ${path.relative(REPO, kept)} (${(fs.statSync(kept).size / 1048576).toFixed(1)} MB), cover ${path.relative(REPO, coverFile)}`,
  );
}

if (import.meta.filename === process.argv[1]) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--version');
  const version = at >= 0 ? args.splice(at, 2)[1] : '1.0.0';
  const publish = args.includes('--publish');
  const ids = args.filter((a) => !a.startsWith('--'));
  for (const id of ids.length ? ids : Object.keys(PACKS)) await looksPackage(id, { version, publish });
}
