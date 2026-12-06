// WebP encoding (a cover's thumbnail, ops/thumb.ts) with libwebp built for WebAssembly (@jsquash/webp, Squoosh's
// build), so the desktop, the CLI and the web Studio make the same file with no program installed. Node cannot fetch
// the module's .wasm by URL as a page does, so it is read from the package here; the tab has its own copy of this
// file (web/src/webp.ts) that lets the package fetch it.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import encode, { init } from '@jsquash/webp/encode.js';

let ready: Promise<unknown> | undefined;

/** RGBA pixels as a lossy WebP at `quality` (0–100). */
export async function encodeWebp(rgba: Uint8ClampedArray, width: number, height: number, quality: number): Promise<Uint8Array> {
  // Node has WebAssembly SIMD, so init picks the SIMD build: compile the same one
  ready ??= init(await WebAssembly.compile(fs.readFileSync(fileURLToPath(import.meta.resolve('@jsquash/webp/codec/enc/webp_enc_simd.wasm')))));
  await ready;
  return new Uint8Array(await encode({ data: rgba, width, height, colorSpace: 'srgb' } as ImageData, { quality }));
}
