// `<Html>` pages' frames kept, for an engine whose pages this browser draws (HTML-in-Canvas, runtime/engine-pages.ts):
// the same store as the desktop's engine keeps (out/baked/pages/, engine/src/outside/cache.rs; docs/decisions/
// gpu-engine.md, "Html frames kept"), under the same names. The engine names a page's frame once it knows the hash of
// the page's folder (`pageFolders`, worked out by the host: /api/page-folder, ops/page-frames.ts); from then on each
// page a frame wants carries its `names`. A page frame found there is handed in from its file (`outsideKept`) and not
// drawn; one drawn exactly is kept (`encodePage`, then PUT /baked/pages/<name>.rgba.z). A page drawn ahead of the
// frame shown (playing) is named only when the engine reaches that frame: its pixels wait until then. A frame baked
// ahead of the playhead (runtime/engine-page-bake.ts) is kept the same way (`bake`).
import type { Answered, Ask } from './engine-media.ts';
import type { PageWanted } from './engine-pages.ts';

/** Drawn pages' pixels waiting for their names, at most this many. */
const HELD = 8;
/** Frames being kept at once: past this, a drawn frame is not kept (it is drawn again when asked). */
const KEEPING = 2;

type Pixels = { width: number; height: number; rgba: Uint8Array };

export function pageFrames(ask: (req: Ask, bytes?: Uint8Array) => Promise<Answered>, base: string, ownMode = false) {
  const url = (p: string) => new URL(p, base).href;
  /** Each page's folder told to the engine, by src. */
  const told = new Map<string, Promise<void>>();
  /** Names found not kept: not asked for again until one is written. */
  const absent = new Set<string>();
  /** Drawn pages' pixels by key and frame, until the engine names that frame. */
  const held = new Map<string, Pixels>();
  const identity = (w: PageWanted) => JSON.stringify([w.key, w.src, w.frame, w.fps, w.css, w.scale, w.state]);
  let keeping = 0,
    epoch = 0;

  /** Tells the engine the folder of each page in `srcs` it does not know yet: their frames are named from then on. */
  const tell = (srcs: string[]): Promise<unknown> => {
    const at = epoch;
    for (const src of srcs) {
      if (told.has(src) || /^https?:/i.test(src)) continue;
      told.set(
        src,
        fetch(url(`/api/page-folder?src=${encodeURIComponent(src)}`))
          .then((r) => r.json() as Promise<{ hash?: string | null }>)
          .then(async ({ hash }) => {
            if (at === epoch && hash) await ask({ op: 'pageFolders', folders: { [src]: hash } });
          })
          .catch(() => {}),
      );
    }
    return Promise.all(srcs.map((s) => told.get(s)));
  };
  const learn = (list: PageWanted[]) => void tell(list.map((w) => w.src));

  /** Hands in each page of `list` whose frame is kept; the pages that came. */
  const fromKept = async (list: PageWanted[]): Promise<{ key: string; frame: number }[]> => {
    const at = epoch;
    learn(list);
    const came: { key: string; frame: number }[] = [];
    for (const w of list) {
      for (const name of (ownMode ? w.names?.slice(-1) : w.names) ?? []) {
        if (absent.has(name)) continue;
        const file = `${name}.rgba.z`;
        const res = await fetch(url(`/baked/pages/${file}`)).catch(() => null);
        if (epoch !== at) break;
        if (!res?.ok) {
          absent.add(name);
          continue;
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (epoch !== at) break;
        const a = await ask({ op: 'outsideKept', key: w.key, frame: w.frame, name: file, width: w.width, height: w.height }, bytes);
        if ((a.answer as { miss?: string } | null)?.miss) {
          absent.add(name);
          continue;
        }
        came.push({ key: w.key, frame: w.frame });
        break;
      }
    }
    return came;
  };

  const put = async (name: string, px: Pixels, signal?: AbortSignal) => {
    const at = epoch;
    keeping++;
    try {
      const file = `${name}.rgba.z`;
      const enc = await ask({ op: 'encodePage', name: file, width: px.width }, px.rgba);
      if (!enc.bytes || signal?.aborted || at !== epoch) return false;
      const res = await fetch(url(`/baked/pages/${file}`), { method: 'PUT', signal, body: enc.bytes as BufferSource }).catch(() => null);
      if (res?.status === 204) absent.delete(name);
      return res?.status === 204;
    } catch {
      return false;
    } finally {
      keeping--;
    }
  };

  /** A drawn page's pixels, straight RGBA as the engine's `encodePage` takes them; null where they cannot be read. */
  const pixels = (bitmap: ImageBitmap): Pixels | null => {
    if (typeof OffscreenCanvas === 'undefined') return null;
    const c = new OffscreenCanvas(bitmap.width, bitmap.height);
    const g = c.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
    if (!g) return null;
    g.drawImage(bitmap, 0, 0);
    return { width: bitmap.width, height: bitmap.height, rgba: new Uint8Array(g.getImageData(0, 0, bitmap.width, bitmap.height).data.buffer) };
  };

  /** A page frame this browser drew exactly: kept under its name, or held until the engine names it. */
  const keep = (w: PageWanted, bitmap: ImageBitmap) => {
    if (keeping >= KEEPING || /^https?:/i.test(w.src)) return;
    const px = pixels(bitmap);
    if (!px) return;
    const name = w.names?.[w.names.length - 1];
    if (name) return void put(name, px);
    held.set(identity(w), px);
    if (held.size > HELD) held.delete(held.keys().next().value!);
  };

  /** The pages a drawn frame wanted, with their names: what was drawn of them ahead is kept now. */
  const named = (pages: PageWanted[]) => {
    for (const w of pages) {
      const id = identity(w);
      const px = held.get(id);
      const name = w.names?.[w.names.length - 1];
      if (!px || !name) continue;
      held.delete(id);
      if (px.width === w.width && px.height === w.height && keeping < KEEPING) void put(name, px);
    }
  };

  /** A page frame baked ahead (runtime/engine-page-bake.ts), kept under its name; done once it is written. */
  const bake = async (name: string, bitmap: ImageBitmap, signal?: AbortSignal) => {
    const px = pixels(bitmap);
    return px ? put(name, px, signal) : false;
  };

  /** A new composition, or the project's files changed: folders are hashed again. */
  const forget = () => {
    epoch++;
    absent.clear();
    told.clear();
    held.clear();
  };

  return { fromKept, keep, named, forget, tell, bake };
}
