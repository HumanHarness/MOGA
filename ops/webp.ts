// WebP encoding (a cover's thumbnail, ops/thumb.ts; a note's frame, ops/registry/note-frames.ts; a PR's evidence,
// scripts/pr-evidence.ts) and decoding with libwebp built for WebAssembly (@jsquash/webp, Squoosh's build), so the
// desktop, the CLI and the web Studio make the same file with no program installed. Node cannot fetch the module's .wasm
// by URL as a page does, so it is read from the package here; the tab has its own copy of this file (web/src/webp.ts)
// that lets the package fetch it.
//
// Each picture gets an instance of its own, let go with it. A WebAssembly memory grows and never shrinks: the package's
// own encode() keeps one instance for the life of the process, so a server that wrote one 1080p lossless frame (a note's)
// held about 100 MB, and one 1920×1920 about 145 MB, from then on, in no heap or external count (the operation monkey's
// leak check, test/tsx-ops-monkey.test.ts, saw RSS grow 120 MB over 20 walks once an engine drew their frames). Only the
// compiled module is kept: instantiating it takes under a millisecond, against tens to hundreds for the picture.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defaultOptions, type EncodeOptions } from '@jsquash/webp/meta.js';
import { initEmscriptenModule } from '@jsquash/webp/utils.js';
import encoder from '@jsquash/webp/codec/enc/webp_enc_simd.js';
import decoder from '@jsquash/webp/codec/dec/webp_dec.js';

const wasm = (file: string) => WebAssembly.compile(fs.readFileSync(fileURLToPath(import.meta.resolve(`@jsquash/webp/codec/${file}`))));
// Node has WebAssembly SIMD, so the SIMD build, as the package's init picks
let encoding: Promise<WebAssembly.Module> | undefined;
let decoding: Promise<WebAssembly.Module> | undefined;

async function encoded(rgba: Uint8ClampedArray, width: number, height: number, options: Partial<EncodeOptions>): Promise<Uint8Array> {
  const codec = await initEmscriptenModule(encoder, await (encoding ??= wasm('enc/webp_enc_simd.wasm')));
  const out = codec.encode(rgba, width, height, { ...defaultOptions, ...options });
  if (!out) throw new Error('Encoding error.');
  return new Uint8Array(out.buffer);
}

/** RGBA pixels as a lossy WebP at `quality` (0–100). */
export const encodeWebp = (rgba: Uint8ClampedArray, width: number, height: number, quality: number) => encoded(rgba, width, height, { quality });

/** Every pixel kept, transparent ones' colour too (`exact`). quality and method are the effort, not the fidelity: 75 and
 * 4 come within a few per cent of the smallest file at a fraction of the time. */
export const LOSSLESS: Partial<EncodeOptions> = { lossless: 1, exact: 1, quality: 75, method: 4 };
/** RGBA pixels as a lossless WebP. It takes seconds for a whole frame: a server asks ops/webp-work.ts. */
export const encodeWebpLossless = (rgba: Uint8ClampedArray, width: number, height: number) => encoded(rgba, width, height, LOSSLESS);

/** A WebP file's RGBA pixels. */
export async function decodeWebp(bytes: Uint8Array): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const codec = await initEmscriptenModule(decoder, await (decoding ??= wasm('dec/webp_dec.wasm')));
  const d = codec.decode(bytes.slice().buffer as ArrayBuffer);
  if (!d) throw new Error('Decoding error');
  return { data: d.data, width: d.width, height: d.height };
}
