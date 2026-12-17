// JPEG encoding (a frame exported as a picture, ops/registry/export-frame.ts) with MozJPEG built for WebAssembly
// (@jsquash/jpeg, Squoosh's build), so the desktop, the CLI and the web Studio make the same file with no program
// installed. As ops/webp.ts does, Node reads the module's .wasm from the package; the tab has its own copy of this file
// (web/src/jpeg.ts) that lets the package fetch it.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import encode, { init } from '@jsquash/jpeg/encode.js';

let ready: Promise<unknown> | undefined;

/** RGBA pixels (alpha ignored: flatten them first) as a JPEG at `quality` (0–100). */
export async function encodeJpeg(rgba: Uint8ClampedArray, width: number, height: number, quality: number): Promise<Uint8Array> {
  ready ??= WebAssembly.compile(fs.readFileSync(fileURLToPath(import.meta.resolve('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm')))).then((m) => init(m));
  await ready;
  return new Uint8Array(await encode({ data: rgba, width, height, colorSpace: 'srgb' } as ImageData, { quality }));
}
