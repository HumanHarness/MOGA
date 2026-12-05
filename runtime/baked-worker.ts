// Decodes baked frames off the stage's main thread (DP2, runtime/baked.ts): fetches a frame's bytes, unpacks them
// (runtime/baked-format.ts, zstd by runtime/fzstd.js) and hands back a picture, so a scrub never waits on a decode.
// Where the page may not start a worker (a page of no origin), the stage imports decodeFrame and runs it itself.
import { unpackFrame } from './baked-format.ts';
import { decompress } from './fzstd.js';

/** A baked frame's picture, from its address. */
export async function decodeFrame(url: string): Promise<{ bmp: ImageBitmap; bytes: number; ms: { fetch: number; decode: number } }> {
  const t0 = performance.now();
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status}`);
  const bytes0 = new Uint8Array(await r.arrayBuffer());
  // fzstd decodes a band several times faster into a buffer of its own than into one handed to it
  const t1 = performance.now();
  const { w, h, rgba } = unpackFrame(bytes0, (b) => decompress(b));
  // premultiplied, as a canvas keeps it, so each draw of it is a copy (a ground under every baked frame: no alpha lost)
  const bmp = await createImageBitmap(new ImageData(new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, rgba.length), w, h), {
    colorSpaceConversion: 'none',
  });
  return { bmp, bytes: w * h * 4, ms: { fetch: t1 - t0, decode: performance.now() - t1 } };
}

type Ask = { key: string; url: string };
type Scope = { onmessage: ((e: MessageEvent<Ask>) => void) | null; postMessage(m: unknown, transfer?: Transferable[]): void };
if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined') {
  const scope = globalThis as unknown as Scope;
  scope.onmessage = async (e) => {
    const { key, url } = e.data;
    try {
      const { bmp, bytes, ms } = await decodeFrame(url);
      scope.postMessage({ key, bmp, bytes, ms }, [bmp]);
    } catch (err) {
      scope.postMessage({ key, error: String(err) });
    }
  };
}
