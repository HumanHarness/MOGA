// The engine preview's bake (docs/decisions/web.md section 7): a second this device could not play in time is baked
// while the preview rests, and played from its bake after. Playing, each second counts the frames the clock skipped
// and those whose `<Html>` pages came late; a second where more than a tenth did is heavy (as the stage's live or bake
// rule, docs/decisions/studio.md). Paused, the heavy seconds are baked, nearest the playhead first: each frame read
// back once every clip frame and page it shows has come (`pixels`), kept losslessly as MOG2 (`encode`) under its key
// (`key`: what it draws, the project's files, `/api/baked-stamp`, and the folder of each `<Html>` page it shows; a page
// with none, on the web, leaves the frame drawn every time), in out/baked/engine/ (ops/engine-baked.ts; OPFS
// on the web). Before that the frames of the film already there are looked up by their names, nearest the playhead
// first, so what was baked before a reload, an edit or an undo is shown again without being played slowly first. Playing a heavy second again, its baked frames are shown (`show`) in place of drawing them; one whose
// file is gone or damaged is drawn and baked again. A draw, a play or a new composition stops a bake where it is.
import type { Answered, Ask } from './engine-media.ts';
import { stretches } from './engine-page-bake.ts';
import type { pageFrames } from './engine-page-frames.ts';
import { atRoot } from './stage-root.ts';

// engine-serve.ts's Rate and At, said again here as engine-serve.ts imports this module
type Rate = { num: number; den: number };
type At = { frame: number; rate: Rate };

/** Past this share of a second's frames skipped or late, the second is heavy. */
const HEAVY = 0.1;
/** How long the preview rests before a bake starts. */
const REST_MS = 600;
/** Baked frames fetched ahead of the one playing. */
const AHEAD = 4;
/** Frames looked up in storage by one request, and those nearest the playhead looked up before anything is baked. */
const LOOKUP = 60;
const NEAR = 3600;

export type Baker = {
  /** A frame playing was drawn: `skipped`, frames the clock passed over before it; `late`, its pages had not come. */
  played(frame: number, rate: Rate, skipped: number, late: boolean): void;
  /** Shows frame `at` from its bake when it is baked; false when it is to be drawn. */
  show(at: At): Promise<boolean>;
  /** The preview rests at `frame` (paused, or a still drawn): heavy seconds are baked after a moment. */
  rest(frame: number, rate: Rate): void;
  /** Anything that changes what frames draw (a load, a solo): what was known of the old one goes. `edited`: it is the
   * same composition still, so the seconds that were heavy are taken to be. */
  forget(edited?: boolean): void;
  /** A page's files changed: no frame known is shown again, and the heavy seconds are baked anew at the next rest. */
  renew(): void;
  /** Stops a bake going on. */
  stop(): void;
};

type Size = { width: number; height: number };
/** A frame as the engine names it, and the `<Html>` pages it shows by their folder. */
type Named = { key: string; pages: Record<string, string> };

/** How a preview draws a frame, as the engine's requests say it: at a share of the composition's pixels (all when left
 * out), and without motion blur. */
export type Quality = { scale?: number; still?: true };

export function baker(
  ask: (req: Ask, bytes?: Uint8Array, current?: () => boolean) => Promise<Answered>,
  exactly: (req: Ask, signal: AbortSignal) => Promise<Answered>,
  base: string,
  version = '',
  pages?: Pick<ReturnType<typeof pageFrames>, 'tell' | 'refresh' | 'same' | 'refuses'> | null,
  /** The preview's picked quality: a frame is baked at it, under a name of its own, and only one at it is shown. */
  quality: () => Quality = () => ({}),
  /** Which of these names are in storage. */
  keptOf: (names: string[]) => Promise<string[]> = async () => [],
): Baker {
  const url = (p: string) => atRoot(p, base);
  /** Frames counted and frames skipped or late, by second. */
  const seconds = new Map<number, { frames: number; slow: number }>();
  const heavy = new Set<number>();
  /** Each baked frame's key, by frame (this composition, these files). */
  const keys = new Map<number, string>();
  /** Frames looked up and not in storage, with the name each would have (this composition, these files). */
  const absent = new Map<number, string | undefined>();
  /** Keys whose file was found damaged: baked again, whatever is there. */
  const damaged = new Set<string>();
  /** Files fetched ahead, by key. */
  const fetched = new Map<string, Promise<Uint8Array | null>>();
  let size: Size | null = null;
  let length = 0;
  let stamp: Promise<string> | null = null;
  let stampWas = '';
  let gen = 0;
  let reading: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stampNow = () =>
    (stamp ??= fetch(url('api/baked-stamp'))
      .then((r) => r.json() as Promise<{ stamp?: string }>)
      .then((j) => j.stamp ?? '')
      .catch(() => ''));
  // as the engine sizes a frame drawn at a scale (engine/src/protocol.rs `draw_at`)
  const pixels = (n: number) => Math.max(1, Math.round(n * (quality().scale ?? 1)));
  const sizeNow = async () => {
    if (size) return size;
    const run = gen;
    const meta = (await ask({ op: 'meta' })).answer as (Size & { frames?: number }) | null;
    if (run !== gen) return null;
    length = meta?.frames ?? 0;
    return (size = meta ? { width: pixels(meta.width), height: pixels(meta.height) } : null);
  };
  const fileOf = (key: string) =>
    fetched.get(key) ??
    fetched
      .set(
        key,
        fetch(url(`baked/engine/${key}.rgba.z`))
          .then(async (r) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : null))
          .catch(() => null),
      )
      .get(key)!;

  const stop = () => {
    gen++;
    reading?.abort();
    reading = undefined;
    clearTimeout(timer);
    // read for the play or the bake that ends here: by the next one a file may be gone, or written
    fetched.clear();
  };

  /** The name frame `at` is kept under; null for one that has none, or once `run` is over. */
  async function nameOf(at: At, run: number): Promise<Named | null> {
    const ask1 = async () =>
      (await ask({ op: 'key', at, stamp: stampWas, ...quality() })).answer as { key?: string; pages?: Record<string, string>; unhashed?: string[] } | null;
    let a = await ask1();
    if (run === gen && a?.unhashed && pages) {
      await pages.tell(a.unhashed);
      if (run === gen) a = await ask1();
    }
    // a page nobody can hash, or that this browser cannot draw: the frame is never whole under a name of its own
    const shows = a?.pages ?? {};
    if (run !== gen || !a?.key || a.unhashed || Object.keys(shows).some((src) => pages?.refuses(src))) return null;
    return { key: a.key, pages: shows };
  }

  /** Looks up which frames are in storage, nearest `from` first, at most `most` of them. */
  async function find(from: number, rate: Rate, run: number, most: number) {
    for (const [start, count] of stretches(from, length, LOOKUP)) {
      if (most <= 0) return;
      most -= count;
      const names = new Map<number, string>();
      for (let frame = start; frame < start + count; frame++) {
        if (keys.has(frame) || absent.has(frame)) continue;
        const named = await nameOf({ frame, rate }, run);
        if (run !== gen) return;
        if (named && !damaged.has(named.key)) names.set(frame, named.key);
        else absent.set(frame, named?.key);
      }
      if (!names.size) continue;
      const kept = new Set(await keptOf([...new Set(names.values())]));
      if (run !== gen) return;
      for (const [frame, key] of names) {
        if (kept.has(key)) keys.set(frame, key);
        else absent.set(frame, key);
      }
    }
  }

  async function bake(from: number, rate: Rate, run: number) {
    const fps = rate.num / rate.den;
    // the project's files as they are now: a clip replaced since, and every key known before names an old frame
    stamp = null;
    const s = version + (await stampNow());
    // and the pages: one edited since says so, which starts this bake again
    if (run === gen) await pages?.refresh();
    if (run !== gen) return;
    if (s !== stampWas) {
      drop();
      stampWas = s;
    }
    const dims = await sizeNow();
    if (!dims) return;
    await find(from, rate, run, NEAR);
    if (run !== gen) return;
    const order = [...heavy].sort((a, b) => Math.abs(a - from / fps) - Math.abs(b - from / fps));
    for (const second of order) {
      const first = Math.ceil(second * fps - 1e-9);
      const end = Math.min(length, Math.ceil((second + 1) * fps - 1e-9));
      for (let frame = first; frame < end; frame++) {
        if (run !== gen) return;
        if (keys.has(frame)) continue;
        const at: At = { frame, rate };
        const named = await nameOf(at, run);
        if (run !== gen) return;
        if (!named) continue;
        const { key, pages: shows } = named;
        // baked since it was looked up (a frame that draws as another)
        if (!damaged.has(key) && (await fileOf(key))) {
          if (run !== gen) return;
          keys.set(frame, key);
          continue;
        }
        fetched.delete(key);
        if (run !== gen) return;
        reading = new AbortController();
        const read = await exactly({ op: 'pixels', at, ...quality() }, reading.signal);
        if (run !== gen) return;
        reading = undefined;
        const got = read.answer as { width?: number; error?: string; pages?: { owed: boolean }[] } | null;
        if (!read.bytes || !got?.width || got.error || got.pages?.some((p) => p.owed !== false)) return;
        const name = `${key}.rgba.z`;
        const file = (await ask({ op: 'encode', name, width: got.width }, read.bytes)).bytes;
        if (!file || run !== gen) return;
        // drawn from the files its key names, unless one changed meanwhile
        if (Object.keys(shows).length && !(await pages?.same(shows))) return;
        if (run !== gen) return;
        const put = await fetch(url(`baked/engine/${name}`), { method: 'PUT', body: file as BufferSource }).catch(() => null);
        if (put?.status !== 204 || run !== gen) return;
        keys.set(frame, key);
        // and every other frame that draws the same: a hold, a loop
        for (const [same, name] of absent) {
          if (name !== key) continue;
          keys.set(same, key);
          absent.delete(same);
        }
        damaged.delete(key);
        fetched.set(key, Promise.resolve(file));
        // a long bake holds no more than the frames played next in memory
        if (fetched.size > 4 * AHEAD) fetched.delete(fetched.keys().next().value!);
      }
    }
    await find(from, rate, run, Infinity);
  }

  /** What was known of the frames in storage goes. */
  const drop = () => {
    keys.clear();
    absent.clear();
    fetched.clear();
  };

  return {
    played(frame, rate, skipped, late) {
      const fps = rate.num / rate.den;
      const second = Math.floor((frame + 1e-6) / fps);
      const n = seconds.get(second) ?? { frames: 0, slow: 0 };
      n.frames += 1 + skipped;
      n.slow += skipped + (late ? 1 : 0);
      seconds.set(second, n);
      if (n.frames >= fps / 2 && n.slow > HEAVY * n.frames) heavy.add(second);
    },
    async show(at) {
      const run = gen;
      const key = keys.get(at.frame);
      // the next frames' files on their way while this one shows, or is drawn: a baked stretch starts with its first
      // file here. Those the clock passed over go
      const near = new Set(Array.from({ length: AHEAD + 1 }, (_, k) => keys.get(at.frame + k)));
      for (const had of fetched.keys()) if (!near.has(had)) fetched.delete(had);
      for (const next of near) if (next && next !== key) void fileOf(next);
      if (!key) return false;
      const dims = await sizeNow();
      if (run !== gen || !dims) return false;
      const file = await fileOf(key);
      if (run !== gen) return false;
      fetched.delete(key);
      if (file) {
        const a = await ask({ op: 'show', name: `${key}.rgba.z`, ...dims }, file, () => run === gen);
        if (run !== gen) return false;
        if (!(a.answer as { miss?: string; error?: string } | null)?.miss && !(a.answer as { error?: string } | null)?.error) return true;
      }
      // gone, or damaged: drawn, and baked again
      if (file) damaged.add(key);
      keys.delete(at.frame);
      heavy.add(Math.floor((at.frame + 1e-6) / (at.rate.num / at.rate.den)));
      return false;
    },
    rest(frame, rate) {
      stop();
      const run = gen;
      timer = setTimeout(() => void bake(frame, rate, run).catch(() => {}), REST_MS);
    },
    forget(edited = false) {
      stop();
      seconds.clear();
      if (!edited) heavy.clear();
      drop();
      damaged.clear();
      size = null;
      stamp = null;
      stampWas = '';
    },
    renew() {
      stop();
      drop();
    },
    stop,
  };
}
