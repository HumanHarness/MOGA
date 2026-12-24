// A picture's placeholder: its ThumbHash (https://evanw.github.io/thumbhash/), about 25 bytes that hold a blurred
// version of it with its colours, aspect and alpha, written in base64. A card shows the placeholder at once and the
// real picture fades in over it once loaded, so a slow network or a big file never leaves an empty box. It is
// worked out when a picture is kept (a Hub cover or packed preview at publish, a picture or video brought into the
// project) and stored beside it; whatever reads it decodes it with the same library (`thumbHashToDataURL`).
import fs from 'node:fs';
import path from 'node:path';
import { rgbaToThumbHash } from 'thumbhash';
import type { Look } from './input-look.ts';
import { readable, stillOf } from './media-read.ts';
import { readPng } from './png-work.ts';

/** ThumbHash takes at most 100 × 100 pixels. */
const MAX = 100;

/** The placeholder of RGBA pixels of any size (shrunk to fit 100 × 100 first, each pixel the mean of its block). */
export function placeholderOfPixels(w: number, h: number, rgba: Uint8Array): string {
  const s = Math.min(1, MAX / Math.max(w, h));
  const W = Math.max(1, Math.round(w * s)),
    H = Math.max(1, Math.round(h * s));
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const y0 = Math.floor((y * h) / H),
      y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / H));
    for (let x = 0; x < W; x++) {
      const x0 = Math.floor((x * w) / W),
        x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / W));
      const sum = [0, 0, 0, 0];
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * w + xx) * 4;
          for (let c = 0; c < 4; c++) sum[c] += rgba[i + c];
        }
      const n = (y1 - y0) * (x1 - x0);
      for (let c = 0; c < 4; c++) out[(y * W + x) * 4 + c] = Math.round(sum[c] / n);
    }
  }
  return Buffer.from(rgbaToThumbHash(W, H, out)).toString('base64');
}

const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/** A PNG's placeholder, read without ffmpeg. */
async function ofPng(b: Uint8Array): Promise<string> {
  const png = await readPng(b);
  return placeholderOfPixels(png.width, png.height, png.data);
}

/** Any picture or video (a video: the frame at `at` seconds), shrunk to fit 100 × 100 as it is read. */
async function ofStill(input: { file: string } | { bytes: Uint8Array }, at = 0, look?: Look): Promise<string> {
  return ofPng(await stillOf(input, { at, box: MAX, format: 'png', look }));
}

/** The placeholder of a picture's bytes (PNG, JPEG, WebP, GIF…), or undefined when it cannot be read. */
export async function placeholderOf(bytes: Uint8Array): Promise<string | undefined> {
  try {
    return await (isPng(bytes) ? ofPng(bytes) : ofStill({ bytes }));
  } catch {
    return undefined;
  }
}

/** The placeholder of a picture or video file (a video: a frame at `at` seconds; footage in camera Log drawn in its
 * colour interpretation), or undefined when unreadable. */
export async function placeholderOfFile(file: string, at = 0, look?: Look): Promise<string | undefined> {
  try {
    if (at <= 0 && !look) {
      const head = Buffer.alloc(8);
      const fd = fs.openSync(file, 'r');
      try {
        fs.readSync(fd, head, 0, 8, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (isPng(head)) return await ofPng(fs.readFileSync(file));
    }
    return await ofStill({ file }, at, look);
  } catch {
    return undefined;
  }
}

/** A string that is a placeholder: base64 of 5 to 48 bytes (a ThumbHash is about 25). */
export const isPlaceholder = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9+/]{7,64}={0,2}$/.test(v);

/** Placeholders being worked out: opening a project lists its library several times at once, and each would draw the same
 * file. */
const making = new Map<string, Promise<string | undefined>>();
function made(file: string, st: fs.Stats, at: number, look?: Look): Promise<string | undefined> {
  const key = JSON.stringify([file, st.size, st.mtimeMs, at, look?.key]);
  let p = making.get(key);
  if (!p) making.set(key, (p = placeholderOfFile(file, at, look).finally(() => making.delete(key))));
  return p;
}

/** colour: the look it was drawn in (Look.key: an interpretation's id, or a config's conversion), so one drawn before
 * the file's interpretation or the project's config changed is drawn again */
type Cached = { size: number; mtime: number; colour?: string; placeholder: string | null };

/** The project's placeholders for its pictures and videos, kept under out/ by file and checked by size and time, so
 * a file changed on disk is read again. A file is named from out/ on: a project moved or copied keeps its own. `placeholders(outDir).get(file)` works one out the first time it is asked;
 * `save()` writes what was added. */
export function placeholders(outDir: string) {
  const store = path.join(outDir, 'placeholders.json');
  const stored = (): Record<string, Cached> => {
    try {
      return JSON.parse(fs.readFileSync(store, 'utf8')) as Record<string, Cached>;
    } catch {
      return {}; // none yet
    }
  };
  const table = stored();
  const keyOf = (file: string) => path.relative(outDir, file).replaceAll(path.sep, '/');
  let added: Record<string, Cached> = {};
  /** What is stored of the file, when it is still the same file drawn the same way. */
  const kept = (file: string, st: fs.Stats, colour?: string): Cached | undefined => {
    const had = table[keyOf(file)];
    return had && had.size === st.size && had.mtime === Math.round(st.mtimeMs) && had.colour === colour ? had : undefined;
  };
  return {
    /** What is already worked out of the file (its placeholder null when it has none); never reads the file. */
    known(file: string, colour?: string): Pick<Cached, 'placeholder'> | undefined {
      const st = fs.statSync(file, { throwIfNoEntry: false });
      return st ? kept(file, st, colour) : { placeholder: null };
    },
    /** The placeholder of a file (a video's: the frame at `at` seconds), drawn in its colour interpretation when it has
     * one; undefined when it cannot be read. */
    async get(file: string, at = 0, look?: Look): Promise<string | undefined> {
      const colour = look?.key;
      let st: fs.Stats;
      try {
        st = fs.statSync(file);
      } catch {
        return undefined;
      }
      const had = kept(file, st, colour);
      if (had) return had.placeholder ?? undefined;
      const p = await made(file, st, at, look);
      // an unreadable file is remembered as having none, unless nothing could read it (ffmpeg missing, installed later)
      if (p || readable()) {
        added[keyOf(file)] = table[keyOf(file)] = { size: st.size, mtime: Math.round(st.mtimeMs), ...(colour ? { colour } : {}), placeholder: p ?? null };
      }
      return p;
    },
    /** Only what is cached: never reads a file. */
    peek(file: string, look?: Look): string | undefined {
      const had = table[keyOf(file)];
      return had?.colour === look?.key ? (had?.placeholder ?? undefined) : undefined;
    },
    save() {
      if (!Object.keys(added).length) return;
      fs.mkdirSync(outDir, { recursive: true });
      // over what another listing saved meanwhile
      fs.writeFileSync(store, JSON.stringify({ ...stored(), ...added }));
      added = {};
    },
  };
}
