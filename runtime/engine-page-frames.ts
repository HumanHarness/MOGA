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
import { atRoot } from './stage-root.ts';

/** Drawn pages' pixels waiting for their names, at most this many. */
const HELD = 8;
/** Frames being kept at once: past this, a drawn frame is not kept (it is drawn again when asked). */
const KEEPING = 2;

type Pixels = { width: number; height: number; rgba: Uint8Array; folder?: string | null };

/** How a browser draws pages, as a number raised whenever its picture of the same page may be another: the frames it
 * keeps are named with it, so those kept before are not shown. */
const DRAWN = 2n;

/** The hash of a page's folder now, as the host works it out; null for a page it has none for. `drawn`: for frames
 * this browser draws, which are its own and not the desktop's (`DRAWN`). */
export async function pageFolder(src: string, base: string, drawn = false): Promise<string | null> {
  const r = await fetch(atRoot(`/api/page-folder?src=${encodeURIComponent(src)}`, base));
  if (!r.ok) throw new Error(`${src}: ${r.status}`);
  const hash = ((await r.json()) as { hash?: string | null }).hash ?? null;
  return hash && drawn ? (BigInt(`0x${hash}`) ^ DRAWN).toString(16).padStart(32, '0') : hash;
}

/** `changed`: the files of a page known here are others now; the engine has been told. `fixed`: for an export, which
 * shows each page as it was when it began: files that change meanwhile only stop its frames from being kept. */
export function pageFrames(
  ask: (req: Ask, bytes?: Uint8Array) => Promise<Answered>,
  base: string,
  ownMode = false,
  changed: () => void = () => {},
  fixed = false,
) {
  const url = (p: string) => atRoot(p, base);
  /** Each page's folder told to the engine, by src. */
  const told = new Map<string, Promise<void>>();
  /** Each page's folder hash, as the engine was told it. */
  const folders = new Map<string, string | null>();
  /** The folder each page handed to the engine was read from. */
  const handed = new Map<string, string | null>();
  /** The folder of each page whose drawer does not say which it read, as it was known when the page was first drawn. */
  const first = new Map<string, string | null>();
  /** Pages of an export whose files changed since it began: no frame of them is kept. */
  const stale = new Set<string>();
  /** Pages this browser cannot draw, with the folder they were found so in (undefined until it is known). */
  const refused = new Map<string, string | null | undefined>();
  /** Names found not kept: not asked for again until one is written. */
  const absent = new Set<string>();
  /** Drawn pages' pixels by key and frame, until the engine names that frame. */
  const held = new Map<string, Pixels>();
  const identity = (w: PageWanted) => JSON.stringify([w.key, w.src, w.frame, w.fps, w.css, w.scale, w.state]);
  let keeping = 0,
    epoch = 0;

  /** Takes `hash` as the folder of `src` and tells the engine; whether the page's files changed. */
  const learn = async (src: string, hash: string | null): Promise<boolean> => {
    const known = folders.has(src);
    if (known && folders.get(src) === hash) return false;
    const at = epoch;
    // what the engine holds of the page came from other files: it lets that go
    if ((known && !hash) || (handed.has(src) && handed.get(src) !== hash)) await ask({ op: 'pageFolders', folders: { [src]: null } });
    if (hash) await ask({ op: 'pageFolders', folders: { [src]: hash } });
    if (at !== epoch) return false;
    folders.set(src, hash);
    if (refused.has(src)) {
      const was = refused.get(src);
      if (was === undefined) refused.set(src, hash);
      else if (was !== hash) refused.delete(src);
    }
    return known;
  };

  /** Asks for the folder of every page known again; whether any page's files changed. */
  const refresh = async (): Promise<boolean> => {
    if (fixed) return false;
    const at = epoch;
    const all = await Promise.all(
      [...folders.keys()].map(async (src) => {
        const hash = await pageFolder(src, base, ownMode).catch(() => undefined);
        return hash !== undefined && at === epoch && (await learn(src, hash));
      }),
    );
    if (at !== epoch || !all.includes(true)) return false;
    changed();
    return true;
  };

  /** Whether each page's files are still those of the hash given. */
  const same = async (pages: Record<string, string>): Promise<boolean> => {
    const now = await Promise.all(Object.keys(pages).map((src) => pageFolder(src, base, ownMode).catch(() => undefined)));
    if (Object.values(pages).every((hash, i) => hash === now[i])) return true;
    if (fixed) Object.entries(pages).forEach(([src, hash], i) => hash !== now[i] && stale.add(src));
    void refresh();
    return false;
  };

  /** A page just drawn: whether the engine may have it. One read from other files than its names say tells of them. */
  const take = async (w: PageWanted, folder: string | null | undefined): Promise<boolean> => {
    if (folder === undefined) {
      if (!first.has(w.src)) first.set(w.src, folders.get(w.src) ?? w.folder ?? null);
      return true;
    }
    if (w.folder && folder !== w.folder) {
      if (fixed) {
        stale.add(w.src);
        return true;
      }
      if (await learn(w.src, folder)) changed();
      return false;
    }
    handed.set(w.src, folder);
    return true;
  };

  /** Tells the engine the folder of each page in `srcs` it does not know yet: their frames are named from then on. */
  const tell = (srcs: string[]): Promise<unknown> => {
    const at = epoch;
    for (const src of srcs) {
      if (told.has(src) || /^https?:/i.test(src)) continue;
      told.set(
        src,
        pageFolder(src, base, ownMode)
          .then(async (hash) => {
            if (at === epoch) await learn(src, hash);
          })
          .catch(() => {}),
      );
    }
    return Promise.all(srcs.map((s) => told.get(s)));
  };
  const hear = (list: PageWanted[]) => void tell(list.map((w) => w.src));

  /** Hands in each page of `list` whose frame is kept; the pages that came. */
  const fromKept = async (list: PageWanted[]): Promise<{ key: string; frame: number }[]> => {
    const at = epoch;
    hear(list);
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

  const put = async (name: string, w: PageWanted, px: Pixels, signal?: AbortSignal) => {
    const at = epoch;
    if (stale.has(w.src)) return false;
    if (px.folder !== undefined && w.folder && px.folder !== w.folder) return false;
    keeping++;
    try {
      const file = `${name}.rgba.z`;
      const enc = await ask({ op: 'encodePage', name: file, width: px.width }, px.rgba);
      if (!enc.bytes || signal?.aborted || at !== epoch) return false;
      // its files may have changed since it was named
      if (w.folder && !(await same({ [w.src]: w.folder }))) return false;
      if (signal?.aborted || at !== epoch) return false;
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
  const keep = (w: PageWanted, bitmap: ImageBitmap, folder?: string | null) => {
    if (keeping >= KEEPING || /^https?:/i.test(w.src)) return;
    const px = pixels(bitmap);
    if (!px) return;
    px.folder = folder === undefined ? first.get(w.src) : folder;
    const name = w.names?.[w.names.length - 1];
    if (name) return void put(name, w, px);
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
      if (px.width === w.width && px.height === w.height && keeping < KEEPING) void put(name, w, px);
    }
  };

  /** A page frame baked ahead (runtime/engine-page-bake.ts), kept under its name; done once it is written. */
  const bake = async (name: string, w: PageWanted, bitmap: ImageBitmap, folder?: string | null, signal?: AbortSignal) => {
    const px = pixels(bitmap);
    if (!px) return false;
    px.folder = folder === undefined ? first.get(w.src) : folder;
    return put(name, w, px, signal);
  };

  /** This browser cannot draw the page: it is not asked for again until its files change or another document loads. */
  const refuse = (w: PageWanted) => void refused.set(w.src, w.folder ?? folders.get(w.src));
  const refuses = (src: string) => refused.has(src);
  /** A page wanted before its folder was known, or named by the one it had before, with the folder as it is known now. */
  const placed = (w: PageWanted): PageWanted => {
    const known = folders.get(w.src);
    if (!known || w.folder === known) return w;
    return { ...w, folder: known, ...(w.folder ? { names: [] } : {}) };
  };

  /** What frames draw changed: folders are hashed again. `loaded`: another document, whose pages are all tried. */
  const forget = (loaded = false) => {
    epoch++;
    if (loaded) {
      refused.clear();
      first.clear();
      stale.clear();
    } else if (fixed) return;
    folders.clear();
    handed.clear();
    absent.clear();
    told.clear();
    held.clear();
  };

  return { fromKept, keep, named, forget, tell, bake, refresh, same, take, refuse, refuses, placed };
}
