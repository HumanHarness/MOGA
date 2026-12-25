// ops/webp.ts in the browser: the package fetches its own .wasm (the build copies it beside the page's scripts).
import encode from '@jsquash/webp/encode.js';

/** RGBA pixels as a lossy WebP at `quality` (0–100). */
export async function encodeWebp(rgba: Uint8ClampedArray, width: number, height: number, quality: number): Promise<Uint8Array> {
  return new Uint8Array(await encode(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height), { quality }));
}

export const LOSSLESS = { lossless: 1, exact: 1, quality: 75, method: 4 };
/** RGBA pixels as a lossless WebP, as ops/webp.ts makes one: every pixel kept, transparent ones' colour too. */
export async function encodeWebpLossless(rgba: Uint8ClampedArray, width: number, height: number): Promise<Uint8Array> {
  return new Uint8Array(await encode(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height), LOSSLESS));
}
