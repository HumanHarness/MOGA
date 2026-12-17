// ops/jpeg.ts in the browser: the package fetches its own .wasm (the build copies it beside the page's scripts).
import encode from '@jsquash/jpeg/encode.js';

/** RGBA pixels (alpha ignored: flatten them first) as a JPEG at `quality` (0–100). */
export async function encodeJpeg(rgba: Uint8ClampedArray, width: number, height: number, quality: number): Promise<Uint8Array> {
  return new Uint8Array(await encode(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height), { quality }));
}
