// A picture's placeholder: its ThumbHash (https://evanw.github.io/thumbhash/), about 25 bytes that hold a blurred
// version of it with its colours, aspect and alpha, written in base64. A card shows the placeholder at once and the
// real picture fades in over it once loaded, so a slow network or a big file never leaves an empty box. It is
// worked out when a picture is kept (a Hub cover or packed preview at publish, a picture or video brought into the
// project) and stored beside it; whatever reads it decodes it with the same library (`thumbHashToDataURL`).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { rgbaToThumbHash } from 'thumbhash';
import { ffmpeg } from './ffmpeg.ts';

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

/** A PNG's placeholder, read here without ffmpeg. */
function ofPng(b: Uint8Array): string {
  const png = PNG.sync.read(Buffer.from(b));
  return placeholderOfPixels(png.width, png.height, new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length));
}

/** Any picture or video ffmpeg reads (a video: the frame at `at` seconds), shrunk by ffmpeg to a small PNG. */
function ofFfmpeg(input: { file: string } | { bytes: Uint8Array }, at = 0): string {
  const r = spawnSync(
    ffmpeg(),
    [
      '-v',
      'error',
      ...(at > 0 ? ['-ss', String(at)] : []),
      '-i',
      'file' in input ? input.file : 'pipe:0',
      '-frames:v',
      '1',
      '-vf',
      `scale=w=${MAX}:h=${MAX}:force_original_aspect_ratio=decrease`,
      '-f',
      'image2pipe',
      '-c:v',
      'png',
      'pipe:1',
    ],
    { input: 'bytes' in input ? input.bytes : undefined, maxBuffer: 4 * 1024 * 1024, timeout: 15_000 },
  );
  if (r.status || !r.stdout?.length) throw new Error(r.stderr?.toString() || 'ffmpeg read no picture');
  return ofPng(r.stdout);
}

/** The placeholder of a picture's bytes (PNG, JPEG, WebP, GIF…), or undefined when it cannot be read. */
export function placeholderOf(bytes: Uint8Array): string | undefined {
  try {
    return isPng(bytes) ? ofPng(bytes) : ofFfmpeg({ bytes });
  } catch {
    return undefined;
  }
}

/** The placeholder of a picture or video file (a video: a frame at `at` seconds), or undefined when unreadable. */
export function placeholderOfFile(file: string, at = 0): string | undefined {
  try {
    if (at <= 0) {
      const head = Buffer.alloc(8);
      const fd = fs.openSync(file, 'r');
      try {
        fs.readSync(fd, head, 0, 8, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (isPng(head)) return ofPng(fs.readFileSync(file));
    }
    return ofFfmpeg({ file }, at);
  } catch {
    return undefined;
  }
}

/** A string that is a placeholder: base64 of 5 to 48 bytes (a ThumbHash is about 25). */
export const isPlaceholder = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9+/]{7,64}={0,2}$/.test(v);

const canFfmpeg = () => {
  try {
    return !!ffmpeg();
  } catch {
    return false;
  }
};

type Cached = { size: number; mtime: number; placeholder: string | null };

/** The project's placeholders for its pictures and videos, kept under out/ by file and checked by size and time, so
 * a file changed on disk is read again. `placeholders(outDir).get(file)` works one out the first time it is asked;
 * `save()` writes what was added. */
export function placeholders(outDir: string) {
  const store = path.join(outDir, 'placeholders.json');
  let table: Record<string, Cached> = {};
  try {
    table = JSON.parse(fs.readFileSync(store, 'utf8')) as Record<string, Cached>;
  } catch {
    // none yet
  }
  let changed = false;
  return {
    /** The placeholder of a file (a video's: the frame at `at` seconds); undefined when it cannot be read. */
    get(file: string, at = 0): string | undefined {
      let st: fs.Stats;
      try {
        st = fs.statSync(file);
      } catch {
        return undefined;
      }
      const had = table[file];
      if (had && had.size === st.size && had.mtime === Math.round(st.mtimeMs)) return had.placeholder ?? undefined;
      const p = placeholderOfFile(file, at);
      // an unreadable file is remembered as having none, unless ffmpeg was missing (installed later, it is read then)
      if (p || canFfmpeg()) {
        table[file] = { size: st.size, mtime: Math.round(st.mtimeMs), placeholder: p ?? null };
        changed = true;
      }
      return p;
    },
    /** Only what is cached: never reads a file. */
    peek(file: string): string | undefined {
      return table[file]?.placeholder ?? undefined;
    },
    save() {
      if (!changed) return;
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(store, JSON.stringify(table));
      changed = false;
    },
  };
}

type Listed = { kind: string; name: string; media?: string; duration?: number; placeholder?: string };

/** The library's rows with their placeholders: a picture's, and a video's of the frame 40% in (the one its card
 * shows). One not worked out yet is, for a second and a half each listing; the rest come on a later one. */
export function withPlaceholders<T extends Listed>(rows: T[], dir: string, outDir: string): T[] {
  const ph = placeholders(outDir);
  const until = Date.now() + 1500;
  for (const r of rows) {
    const video = r.kind === 'reference';
    if (!video && !(r.kind === 'media' && r.media === 'image')) continue;
    const f = path.resolve(dir, r.name);
    const p = Date.now() < until ? ph.get(f, video ? +((r.duration ?? 0) * 0.4).toFixed(2) : 0) : ph.peek(f);
    if (p) r.placeholder = p;
  }
  ph.save();
  return rows;
}
