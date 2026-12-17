// WebP encoding (a cover's thumbnail, ops/thumb.ts; a PR's evidence, scripts/pr-evidence.ts) and decoding with libwebp
// built for WebAssembly (@jsquash/webp, Squoosh's build), so the desktop, the CLI and the web Studio make the same file
// with no program installed. Node cannot fetch the module's .wasm by URL as a page does, so it is read from the package
// here; the tab has its own copy of this file (web/src/webp.ts) that lets the package fetch it.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import encode, { init } from '@jsquash/webp/encode.js';
import decode, { init as initDecode } from '@jsquash/webp/decode.js';

let ready: Promise<unknown> | undefined;
let decoding: Promise<unknown> | undefined;

const wasm = (file: string) => WebAssembly.compile(fs.readFileSync(fileURLToPath(import.meta.resolve(`@jsquash/webp/codec/${file}`))));

async function encoded(rgba: Uint8ClampedArray, width: number, height: number, options: Record<string, number>): Promise<Uint8Array> {
  // Node has WebAssembly SIMD, so init picks the SIMD build: compile the same one
  ready ??= init(await wasm('enc/webp_enc_simd.wasm'));
  await ready;
  return new Uint8Array(await encode({ data: rgba, width, height, colorSpace: 'srgb' } as ImageData, options));
}

/** RGBA pixels as a lossy WebP at `quality` (0–100). */
export const encodeWebp = (rgba: Uint8ClampedArray, width: number, height: number, quality: number) => encoded(rgba, width, height, { quality });

/** RGBA pixels as a lossless WebP: every pixel kept, transparent ones' colour too (`exact`). quality and method are the
 * effort, not the fidelity: 75 and 4 come within a few per cent of the smallest file at a fraction of the time. */
export const encodeWebpLossless = (rgba: Uint8ClampedArray, width: number, height: number) =>
  encoded(rgba, width, height, { lossless: 1, exact: 1, quality: 75, method: 4 });

/** A WebP file's RGBA pixels. */
export async function decodeWebp(bytes: Uint8Array): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  decoding ??= initDecode(await wasm('dec/webp_dec.wasm'));
  await decoding;
  const d = await decode(bytes.slice().buffer as ArrayBuffer);
  return { data: d.data, width: d.width, height: d.height };
}
