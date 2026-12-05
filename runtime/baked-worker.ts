// Decodes baked frames off the stage's main thread (DP2, runtime/baked.ts): fetches a frame's bytes, unpacks them
// (runtime/baked-format.ts, zstd by runtime/fzstd.js) and hands back a picture, so a scrub never waits on a decode.
// Where the page may not start a worker (a page of no origin), the stage imports decodeFrame and runs it itself.
import { unpackFrame } from './baked-format.ts';
import { decompress } from './fzstd.js';

/** A baked frame's picture, from its address. */
export async function decodeFrame(url: string): Promise<{ bmp: ImageBitmap; bytes: number }> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status}`);
  const { w, h, rgba } = unpackFrame(new Uint8Array(await r.arrayBuffer()), (b, into) => decompress(b, into));
  const bmp = await createImageBitmap(new ImageData(new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, rgba.length), w, h), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  return { bmp, bytes: w * h * 4 };
}

type Ask = { key: string; url: string };
type Scope = { onmessage: ((e: MessageEvent<Ask>) => void) | null; postMessage(m: unknown, transfer?: Transferable[]): void };
if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined') {
  const scope = globalThis as unknown as Scope;
  scope.onmessage = async (e) => {
    const { key, url } = e.data;
    try {
      const { bmp, bytes } = await decodeFrame(url);
      scope.postMessage({ key, bmp, bytes }, [bmp]);
    } catch (err) {
      scope.postMessage({ key, error: String(err) });
    }
  };
}
