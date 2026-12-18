// What a file's stills are drawn in when the project says what it was recorded in (docs/decisions/colour.md#input-space):
// the same look the engine draws, for what draws a file without the engine (thumbnails, placeholders, covers, frame
// strips, `look`, reference frames). A camera interpretation's look is baked once into core/colour-luts/<id>.cube; a
// space of the project's colour configuration (`ocio:<space>`) has its look baked from the config by the engine's own
// code (moga_format::ocio::Input::cube, in the compiler's Wasm), named by what the conversion depends on, so a still
// drawn before the config, its working space or a LUT it uses changed is never taken for one drawn after.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { colourSettingOf } from '../core/project-colour.ts';
import { interpretation } from '../core/colour-interpretations.ts';
import { parseCube } from '../core/grade.ts';
import { bundle, inputLook, inspectBundle } from './colour-config.ts';

/** What names a colour configuration's space where an interpretation's id goes (engine/src/colour.rs CONFIG_SPACE). */
export const CONFIG_SPACE = 'ocio:';

/** A space of the config, or undefined for a built-in interpretation's id. */
export const configSpaceOf = (colour: string | undefined): string | undefined =>
  colour?.startsWith(CONFIG_SPACE) ? colour.slice(CONFIG_SPACE.length) : undefined;

/** How a file's stills are drawn: `key` names the look (a still's cache keys hold it), `camera` reads a video's
 * Y′CbCr as code values (a camera's encoding; otherwise its own range), and the look is a `.cube` file (`lut`) or its
 * text (`cube`, which the browser parses). */
export type Look = { key: string; camera: boolean; lut: string; cube?: string };

/** Looks of configs' spaces by key, for the browser's stills, which read no files of their own. */
const baked = new Map<string, Look>();

/** The look a still of `colour` (a file's interpretation, as library/media.json keeps it) is drawn with in the
 * project in `dir`, or undefined to draw the file by its tags: no interpretation, or a space the project's
 * config does not have or cannot read (the engine draws such a file by its tags too). */
export async function lookOf(dir: string, colour: string | undefined): Promise<Look | undefined> {
  if (!colour) return undefined;
  const space = configSpaceOf(colour);
  if (space === undefined) {
    if (!interpretation(colour)) return undefined;
    // beside ops/ in the repository and in the npm package, whose dist/moga.js holds this module (REPO, ops/project.ts)
    return { key: colour, camera: true, lut: path.resolve(import.meta.dirname, '..', 'core', 'colour-luts', `${colour}.cube`) };
  }
  let setting;
  try {
    setting = colourSettingOf(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')));
  } catch {
    return undefined;
  }
  if (!setting) return undefined;
  try {
    const i = await inputLook(await bundle(path.resolve(dir, setting.config)), space, setting.working);
    const key = `ocio-${i.fingerprint}`;
    const had = baked.get(key);
    if (had) return had;
    // content-addressed: any process drawing this conversion finds the same file
    const lut = path.join(os.tmpdir(), 'moga-input-looks', `${i.fingerprint}.cube`);
    if (!fs.existsSync(lut)) {
      fs.mkdirSync(path.dirname(lut), { recursive: true });
      const tmp = `${lut}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, i.cube);
      fs.renameSync(tmp, lut);
    }
    const look = { key, camera: i.camera, lut, cube: i.cube };
    baked.set(key, look);
    return look;
  } catch {
    return undefined;
  }
}

/** Points a side the camera match compares at: 13 lands on every third of a built-in look's 37 (36 = 3 × 12). */
const MATCH_SIDE = 13;
/** How far apart, in 255ths of the sRGB still, two readings may draw and still be one camera's: a 3D table's own
 * interpolation, never the gap between two cameras' curves or gamuts (tens of 255ths in the mid-tones). */
const MATCH_TOLERANCE = 3;

const encode = (v: number) => {
  const c = Math.min(1, Math.max(0, v));
  return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
};

/** The one space of the project's colour configuration that reads a file as the built-in interpretation `id` does
 * (a camera's curve and gamut the import read from its metadata), or undefined when none does, or more than one does:
 * a guess between two would be a choice the person did not make. Matched by what each draws (its look at the same
 * codes), not by names, which configs write as they like. */
export async function configSpaceFor(dir: string, id: string): Promise<string | undefined> {
  if (!interpretation(id)) return undefined;
  let setting;
  try {
    setting = colourSettingOf(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')));
  } catch {
    return undefined;
  }
  if (!setting) return undefined;
  const builtIn = parseCube(fs.readFileSync(path.resolve(import.meta.dirname, '..', 'core', 'colour-luts', `${id}.cube`), 'utf8'));
  const step = (builtIn.size - 1) / (MATCH_SIDE - 1);
  if (!Number.isInteger(step)) return undefined;
  const at = (n: number) => {
    const [i, j, k] = [n % MATCH_SIDE, Math.floor(n / MATCH_SIDE) % MATCH_SIDE, Math.floor(n / MATCH_SIDE ** 2)].map((v) => v * step);
    return 3 * (i + builtIn.size * (j + builtIn.size * k));
  };
  let b;
  try {
    b = await bundle(path.resolve(dir, setting.config));
  } catch {
    return undefined;
  }
  const info = await inspectBundle(b);
  const found: string[] = [];
  for (const s of info.spaces) {
    if (!s.input || s.inactive) continue;
    let look;
    try {
      look = await inputLook(b, s.name, setting.working, MATCH_SIDE);
    } catch {
      continue;
    }
    const theirs = parseCube(look.cube).data;
    let worst = 0;
    for (let n = 0; n < MATCH_SIDE ** 3 && worst <= MATCH_TOLERANCE; n++)
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(encode(theirs[3 * n + c]!) - encode(builtIn.data[at(n) + c]!)));
    if (worst <= MATCH_TOLERANCE) found.push(look.space);
  }
  return found.length === 1 ? found[0] : undefined;
}
