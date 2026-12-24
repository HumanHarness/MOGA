// The engine preview's bake (docs/decisions/web.md section 7): a second this device could not play in time is baked
// while the preview rests, and played from its bake after. Playing, each second counts the frames the clock skipped
// and those whose `<Html>` pages came late; a second where more than a tenth did is heavy (as the stage's live or bake
// rule, docs/decisions/studio.md). Paused, the heavy seconds are baked, nearest the playhead first: each frame read
// back once every clip frame and page it shows has come (`pixels`), kept losslessly as MOG2 (`encode`) under its key
// (`key`: what it draws, the project's files, `/api/baked-stamp`, and the folder of each `<Html>` page it shows; a page
// with none, on the web, leaves the frame drawn every time), in out/baked/engine/ (ops/engine-baked.ts; OPFS
// on the web). Playing a heavy second again, its baked frames are shown (`show`) in place of drawing them; one whose
// file is gone or damaged is drawn and baked again. A draw, a play or a new composition stops a bake where it is.
import type { Answered, Ask } from './engine-media.ts';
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

export type Baker = {
  /** A frame playing was drawn: `skipped`, frames the clock passed over before it; `late`, its pages had not come. */
  played(frame: number, rate: Rate, skipped: number, late: boolean): void;
  /** Shows frame `at` from its bake when it is baked; false when it is to be drawn. */
  show(at: At): Promise<boolean>;
  /** The preview rests at `frame` (paused, or a still drawn): heavy seconds are baked after a moment. */
  rest(frame: number, rate: Rate): void;
  /** Anything that changes what frames draw (a load, a solo): what was known of the old one goes. */
  forget(): void;
  /** A page's files changed: no frame known is shown again, and the heavy seconds are baked anew at the next rest. */
  renew(): void;
  /** Stops a bake going on. */
  stop(): void;
};

type Size = { width: number; height: number };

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
): Baker {
  const url = (p: string) => atRoot(p, base);
  /** Frames counted and frames skipped or late, by second. */
  const seconds = new Map<number, { frames: number; slow: number }>();
  const heavy = new Set<number>();
  /** Each baked frame's key, by frame (this composition, these files). */
  const keys = new Map<number, string>();
  /** Keys whose file was found damaged: baked again, whatever is there. */
  const damaged = new Set<string>();
  /** Files fetched ahead, by key. */
  const fetched = new Map<string, Promise<Uint8Array | null>>();
  let size: Size | null = null;
  let stamp: Promise<string> | null = null;
  let stampWas = '';
  let gen = 0;
  let reading: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stampNow = () =>
    (stamp ??= fetch(url('/api/baked-stamp'))
      .then((r) => r.json() as Promise<{ stamp?: string }>)
      .then((j) => j.stamp ?? '')
      .catch(() => ''));
  // as the engine sizes a frame drawn at a scale (engine/src/protocol.rs `draw_at`)
  const pixels = (n: number) => Math.max(1, Math.round(n * (quality().scale ?? 1)));
  const sizeNow = async () => {
    if (size) return size;
    const run = gen;
    const meta = (await ask({ op: 'meta' })).answer as Size | null;
    if (run !== gen) return null;
    return (size = meta ? { width: pixels(meta.width), height: pixels(meta.height) } : null);
  };
  const fileOf = (key: string) =>
    fetched.get(key) ??
    fetched
      .set(
        key,
        fetch(url(`/baked/engine/${key}.rgba.z`))
          .then(async (r) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : null))
          .catch(() => null),
      )
      .get(key)!;

  const stop = () => {
    gen++;
    reading?.abort();
    reading = undefined;
    clearTimeout(timer);
  };

  async function bake(from: number, rate: Rate, run: number) {
    const fps = rate.num / rate.den;
    const order = [...heavy].sort((a, b) => Math.abs(a - from / fps) - Math.abs(b - from / fps));
    // the project's files as they are now: a clip replaced since, and every key known before names an old frame
    stamp = null;
    const s = version + (await stampNow());
    // and the pages: one edited since says so, which starts this bake again
    if (run === gen) await pages?.refresh();
    if (run !== gen) return;
    if (s !== stampWas) {
      keys.clear();
      fetched.clear();
      stampWas = s;
    }
    const dims = await sizeNow();
    if (!dims) return;
    for (const second of order) {
      const first = Math.ceil(second * fps - 1e-9);
      const end = Math.ceil((second + 1) * fps - 1e-9);
      for (let frame = first; frame < end; frame++) {
        if (run !== gen) return;
        if (keys.has(frame)) continue;
        const at: At = { frame, rate };
        const named = async () =>
          (await ask({ op: 'key', at, stamp: s, ...quality() })).answer as { key?: string; pages?: Record<string, string>; unhashed?: string[] } | null;
        let a = await named();
        if (run !== gen) return;
        if (a?.unhashed && pages) {
          await pages.tell(a.unhashed);
          if (run !== gen) return;
          a = await named();
        }
        if (run !== gen) return;
        // a page nobody can hash, or that this browser cannot draw: the frame is never whole under a name of its own
        const shows = a?.pages ?? {};
        if (a?.unhashed || Object.keys(shows).some((src) => pages?.refuses(src))) continue;
        const key = a?.key;
        if (!key) return;
        // baked before (another session, or a frame that draws as another)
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
        const put = await fetch(url(`/baked/engine/${name}`), { method: 'PUT', body: file as BufferSource }).catch(() => null);
        if (put?.status !== 204 || run !== gen) return;
        keys.set(frame, key);
        damaged.delete(key);
        fetched.set(key, Promise.resolve(file));
        // a long bake holds no more than the frames played next in memory
        if (fetched.size > 4 * AHEAD) fetched.delete(fetched.keys().next().value!);
      }
    }
  }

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
      if (!key) return false;
      const dims = await sizeNow();
      if (run !== gen || !dims) return false;
      // the next frames' files on their way while this one shows
      for (let k = 1; k <= AHEAD; k++) {
        const next = keys.get(at.frame + k);
        if (next) void fileOf(next);
      }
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
      if (!heavy.size) return;
      const run = gen;
      timer = setTimeout(() => void bake(frame, rate, run).catch(() => {}), REST_MS);
    },
    forget() {
      stop();
      seconds.clear();
      heavy.clear();
      keys.clear();
      fetched.clear();
      damaged.clear();
      size = null;
      stamp = null;
      stampWas = '';
    },
    renew() {
      stop();
      keys.clear();
      fetched.clear();
    },
    stop,
  };
}
