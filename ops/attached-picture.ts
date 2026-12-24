// A picture a person adds to a message or a note, made small (#1787): a pasted 4K screenshot is several MB as a PNG, kept
// in the project and sent on every sync, and it is there to be looked at, never drawn in a video. PNG, BMP and TIFF
// become WebP; JPEG, WebP, GIF, AVIF and SVG are small already and a second encoding would only cost quality.
//
// Lossless or lossy is decided by the picture itself: SAMPLES patches spread over it are encoded losslessly, and a
// picture whose patches take more than PHOTO bits a pixel is a photo. Measured on this repository's pictures: text,
// screens and drawings take 0 to 2, a screen with footage in it up to 3, and photos 3.4 to 8.3 (more straight from a
// camera, whose noise no earlier encoding took out). Everything under the line keeps every pixel.
//
// What WebP cannot hold is left as it came: more than 8 bits a channel, HDR (cICP), an animated PNG, a turned picture
// (EXIF orientation), a side past WebP's 16383. So is a picture past MAX_PIXELS, and one there is no memory for now
// (ops/memory-lease.ts): making it small only saves space, so it never waits for a render or takes what one needs. The
// colour profile goes along, or a Mac's screenshots, which are in the display's own colours, would change.
//
// A 4K picture takes seconds, and `moga serve` answers everything from one thread, so a worker of its own does it and
// ends with it, taking its memory along. As in ops/png-work.ts its code is sent as source, so the bundled CLI needs no
// second file; where no worker starts (a browser tab) the same function runs here.
import fs from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { holdMemory } from './memory-lease.ts';
import { encodeWebp, encodeWebpLossless } from './webp.ts';

type Pixels = { width: number; height: number; data: Uint8Array; icc?: Uint8Array };
type Libs = {
  png(bytes: Uint8Array): { width: number; height: number; data: Uint8Array };
  tiff: typeof import('utif2');
  inflate(bytes: Uint8Array): Uint8Array;
  lossless(rgba: Uint8ClampedArray, width: number, height: number): Promise<Uint8Array>;
  lossy(rgba: Uint8ClampedArray, width: number, height: number): Promise<Uint8Array>;
};
/** The kinds made small, by extension. */
export const COMPACTED = /\.(png|bmp|tiff?)$/i;
/** An 8K screen's worth. Past it one picture takes 2 GB and most of a minute. */
const MAX_PIXELS = 36e6;
/** What making one small holds at its peak, measured (a picture of 2 to 40 million pixels): its own bytes, decoded, in
 * the encoder, and the encoder's work. */
const BYTES_A_PIXEL = 48;

// ---- self-contained: it runs in the worker from its source text, so it names only its arguments

/** The picture as WebP, or null to keep it as it came. */
async function compact(libs: Libs, bytes: Uint8Array): Promise<Uint8Array | null> {
  const PATCH = 128;
  const SAMPLES = 16;
  const PHOTO = 3.2;
  const MAX_SIDE = 16383;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fits = (w: number, h: number) => w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE;
  const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

  const readPng = (): Pixels | null => {
    if (v.getUint32(0) !== 0x89504e47 || !fits(v.getUint32(16), v.getUint32(20)) || bytes[24]! > 8) return null;
    let icc: Uint8Array | undefined;
    for (let at = 8; at + 12 <= bytes.length; at += 12 + v.getUint32(at)) {
      const kind = text(at + 4);
      if (kind === 'IDAT') break;
      if (kind === 'acTL' || kind === 'cICP' || kind === 'eXIf') return null;
      if (kind === 'iCCP') {
        const body = bytes.subarray(at + 8, at + 8 + v.getUint32(at));
        icc = libs.inflate(body.subarray(body.indexOf(0) + 2));
      }
    }
    return { ...libs.png(bytes), ...(icc ? { icc } : {}) };
  };

  // uncompressed, 24 or 32 bits: what a clipboard and a screenshot tool write
  const readBmp = (): Pixels | null => {
    if (bytes[0] !== 0x42 || bytes[1] !== 0x4d) return null;
    const from = v.getUint32(10, true);
    const head = v.getUint32(14, true);
    if (head < 40) return null;
    const width = v.getInt32(18, true);
    const tall = v.getInt32(22, true);
    const height = Math.abs(tall);
    const bits = v.getUint16(28, true);
    const how = v.getUint32(30, true);
    if (!fits(width, height) || (bits !== 24 && bits !== 32) || (how !== 0 && !(how === 3 && bits === 32))) return null;
    // masks other than blue, green, red in that order are left alone
    if (how === 3 && (v.getUint32(54, true) !== 0xff0000 || v.getUint32(58, true) !== 0xff00 || v.getUint32(62, true) !== 0xff)) return null;
    const step = bits / 8;
    const row = Math.ceil((width * step) / 4) * 4;
    if (from + row * height > bytes.length) return null;
    // the fourth byte is alpha only where the header says so; elsewhere it is padding, often 0
    const clear = head >= 56 && how === 3 && v.getUint32(66, true) === 0xff000000;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      const line = from + (tall > 0 ? height - 1 - y : y) * row;
      for (let x = 0; x < width; x++) {
        const i = line + x * step;
        data.set([bytes[i + 2]!, bytes[i + 1]!, bytes[i]!, clear ? bytes[i + 3]! : 255], (y * width + x) * 4);
      }
    }
    return { width, height, data };
  };

  const readTiff = (): Pixels | null => {
    const file = bytes.slice().buffer;
    const pages = libs.tiff.decode(file);
    const page = pages[0] as (Record<string, number[] | undefined> & { width: number; height: number }) | undefined;
    if (!page || pages.length > 1 || (page.t258 ?? [8]).some((b) => b > 8) || (page.t274?.[0] ?? 1) !== 1) return null;
    if (!fits(page.t256?.[0] ?? 0, page.t257?.[0] ?? 0)) return null;
    libs.tiff.decodeImage(file, page as never);
    const icc = page.t34675;
    return { width: page.width, height: page.height, data: libs.tiff.toRGBA8(page as never), ...(icc ? { icc: Uint8Array.from(icc) } : {}) };
  };

  const p = readPng() ?? readBmp() ?? (text(0) === 'II*\0' || text(0) === 'MM\0*' ? readTiff() : null);
  if (!p) return null;
  const rgba = new Uint8ClampedArray(p.data.buffer as ArrayBuffer, p.data.byteOffset, p.data.length);

  // patches on a grid over the picture, side by side in one strip; a small picture is measured whole
  let sample = { data: rgba, width: p.width, height: p.height };
  if (p.width >= PATCH * 4 && p.height >= PATCH * 4) {
    const data = new Uint8ClampedArray(PATCH * PATCH * SAMPLES * 4);
    for (let n = 0; n < SAMPLES; n++) {
      const x = Math.floor(((p.width - PATCH) * (n % 4)) / 3);
      const y = Math.floor(((p.height - PATCH) * Math.floor(n / 4)) / 3);
      for (let r = 0; r < PATCH; r++) {
        const at = ((y + r) * p.width + x) * 4;
        data.set(rgba.subarray(at, at + PATCH * 4), (n * PATCH + r) * PATCH * 4);
      }
    }
    sample = { data, width: PATCH, height: PATCH * SAMPLES };
  }
  const bits = ((await libs.lossless(sample.data, sample.width, sample.height)).length * 8) / (sample.width * sample.height);
  const webp = await (bits > PHOTO ? libs.lossy : libs.lossless)(rgba, p.width, p.height);
  if (!p.icc) return webp;

  // the profile goes in an extended file: VP8X says it is there, ICCP holds it, then the picture's own chunks
  const own = String.fromCharCode(...webp.subarray(12, 16)) === 'VP8X';
  const w = new DataView(webp.buffer, webp.byteOffset, webp.byteLength);
  // a lossless picture's header has a bit for alpha; a lossy one with alpha is an extended file already
  const alpha = !own && String.fromCharCode(...webp.subarray(12, 16)) === 'VP8L' && (w.getUint32(21, true) >>> 28) & 1;
  const rest = webp.subarray(own ? 30 : 12);
  const pad = p.icc.length & 1;
  const out = new Uint8Array(30 + 8 + p.icc.length + pad + rest.length);
  const o = new DataView(out.buffer);
  const put = (at: number, name: string) =>
    out.set(
      [...name].map((c) => c.charCodeAt(0)),
      at,
    );
  put(0, 'RIFF');
  o.setUint32(4, out.length - 8, true);
  put(8, 'WEBPVP8X');
  o.setUint32(16, 10, true);
  out[20] = 0x20 | (own ? webp[20]! : alpha ? 0x10 : 0);
  for (let i = 0; i < 3; i++) {
    out[24 + i] = ((p.width - 1) >> (8 * i)) & 255;
    out[27 + i] = ((p.height - 1) >> (8 * i)) & 255;
  }
  put(30, 'ICCP');
  o.setUint32(34, p.icc.length, true);
  out.set(p.icc, 38);
  out.set(rest, 38 + p.icc.length + pad);
  return out;
}

async function worker(run: typeof compact, at: { png: string; tiff: string; codec: string; utils: string; wasm: string }, bytes: Uint8Array) {
  const { parentPort } = process.getBuiltinModule('node:worker_threads');
  try {
    const load = process.getBuiltinModule('node:module').createRequire(at.png);
    const { PNG } = load(at.png);
    const { default: codec } = await import(at.codec);
    const { initEmscriptenModule } = await import(at.utils);
    const { defaultOptions } = await import(at.utils.replace('utils.js', 'meta.js'));
    const wasm = await WebAssembly.compile(process.getBuiltinModule('node:fs').readFileSync(at.wasm));
    const encode = async (rgba: Uint8ClampedArray, width: number, height: number, o: object) => {
      const got = (await initEmscriptenModule(codec, wasm)).encode(rgba, width, height, { ...defaultOptions, ...o });
      if (!got) throw new Error('Encoding error.');
      return new Uint8Array(got);
    };
    const out = await run(
      {
        png: (b) => PNG.sync.read(Buffer.from(b.buffer, b.byteOffset, b.length)),
        tiff: load(at.tiff),
        inflate: (b) => process.getBuiltinModule('node:zlib').inflateSync(b),
        lossless: (d, w, h) => encode(d, w, h, { lossless: 1, exact: 1, quality: 75, method: 4 }),
        lossy: (d, w, h) => encode(d, w, h, { quality: 90 }),
      },
      bytes,
    );
    parentPort!.postMessage({ out });
  } catch (e) {
    parentPort!.postMessage({ error: (e as Error).message });
  }
}

// ---- this thread's side

async function here(bytes: Uint8Array) {
  const { PNG } = await import('pngjs');
  const { default: tiff } = await import('utif2');
  return compact(
    {
      png: (b) => PNG.sync.read(Buffer.from(b.buffer, b.byteOffset, b.length)),
      tiff,
      inflate: (b) => inflateSync(b),
      lossless: encodeWebpLossless,
      lossy: (d, w, h) => encodeWebp(d, w, h, 90),
    },
    bytes,
  );
}

/** How many pixels its header says it has; none for a file that is not what its name says. */
async function pixels(bytes: Uint8Array): Promise<number> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (v.getUint32(0) === 0x89504e47) return v.getUint32(16) * v.getUint32(20);
  if (v.getUint16(0) === 0x424d) return Math.abs(v.getInt32(18, true) * v.getInt32(22, true));
  const { default: tiff } = await import('utif2');
  const page = tiff.decode(bytes.slice().buffer)[0] as Record<string, number[] | undefined> | undefined;
  return (page?.t256?.[0] ?? 0) * (page?.t257?.[0] ?? 0);
}

function there(bytes: Uint8Array): Promise<Uint8Array | null> | undefined {
  try {
    const { Worker } = process.getBuiltinModule('node:worker_threads');
    const url = (m: string) => import.meta.resolve(m);
    const file = (m: string) => process.getBuiltinModule('node:url').fileURLToPath(url(m));
    const at = {
      png: file('pngjs'),
      tiff: file('utif2'),
      codec: url('@jsquash/webp/codec/enc/webp_enc_simd.js'),
      utils: url('@jsquash/webp/utils.js'),
      wasm: file('@jsquash/webp/codec/enc/webp_enc_simd.wasm'),
    };
    // sched: asked via memory; compactPicture holds what it takes until it ends
    const w = new Worker(`(${worker})(${compact}, ${JSON.stringify(at)}, require('node:worker_threads').workerData)`, { eval: true, workerData: bytes });
    return new Promise((done, fail) => {
      let said: { out?: Uint8Array | null; error?: string } = { error: 'the picture worker ended early' };
      w.on('message', (m: typeof said) => {
        said = m;
        void w.terminate();
      });
      w.on('error', fail);
      // answered once it is gone, its memory with it
      w.on('exit', () => (said.error === undefined ? done(said.out ?? null) : fail(new Error(said.error))));
    });
  } catch {
    // no threads (the web version): done on this one
  }
}

/** `bytes` of picture `name` as a smaller WebP, with its new name; null to keep it as it came: a kind that is small
 * already, one WebP cannot hold or there is no memory for, a damaged file (kept, and told apart where it is shown), or a
 * WebP no smaller. */
export async function compactPicture(name: string, bytes: Uint8Array): Promise<{ name: string; bytes: Uint8Array } | null> {
  if (!COMPACTED.test(name)) return null;
  const n = await pixels(bytes).catch(() => 0);
  const release = n > 0 && n <= MAX_PIXELS ? holdMemory((n * BYTES_A_PIXEL) / 2 ** 30, { ask: false }) : undefined;
  if (!release) return null;
  const out = await (there(bytes) ?? here(bytes)).catch(() => null).finally(release);
  return out && out.length < bytes.length ? { name: name.replace(COMPACTED, '.webp'), bytes: out } : null;
}

/** What import_file takes in for a picture that goes with a message or a note, as compactPicture makes it; null: the
 * file as given. Two pictures of one name that differ (a.png and a.bmp both become a.webp) each keep a name of their own. */
export async function attachedPicture(
  dir: string,
  i: { name?: string; path?: string; data?: string },
  sent?: Buffer,
): Promise<{ name: string; bytes: Buffer } | null> {
  const name = path.basename(i.name ?? i.path ?? '');
  if (!COMPACTED.test(name) || (!sent && !i.data && !fs.statSync(i.path!, { throwIfNoEntry: false })?.isFile())) return null;
  const got = await compactPicture(name, sent ?? (i.data ? Buffer.from(i.data, 'base64') : fs.readFileSync(i.path!)));
  if (!got) return null;
  const bytes = Buffer.from(got.bytes);
  for (let n = 1; ; n++) {
    const as = n === 1 ? got.name : got.name.replace(/\.webp$/, `-${n}.webp`);
    const f = path.join(dir, 'media', as);
    if (!fs.existsSync(f) || fs.readFileSync(f).equals(bytes)) return { name: as, bytes };
  }
}
