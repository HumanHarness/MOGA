// The engine preview's bake (docs/decisions/web.md section 7): a second this device could not play in time is baked
// while the preview rests, and played from its bake after. Playing, each second counts the frames the clock skipped
// and those whose `<Html>` pages came late; a second where more than a tenth did is heavy (as the stage's live or bake
// rule, docs/decisions/studio.md). Paused, the heavy seconds are baked, nearest the playhead first: each frame read
// back once every clip frame and page it shows has come (`pixels`), kept losslessly as MOG2 (`encode`) under its key
// (`key`: what it draws and the project's files, `/api/baked-stamp`), in out/baked/engine/ (ops/engine-baked.ts; OPFS
// on the web). Playing a heavy second again, its baked frames are shown (`show`) in place of drawing them; one whose
// file is gone or damaged is drawn and baked again. A draw, a play or a new composition stops a bake where it is.
// Frames that show `<Html>` pages, which the host draws and which can come late on any device, are baked ahead of the
// playhead too (the next AHEAD_S seconds) before they are played at all, so a play from where the preview rests starts
// on time.
import type { Answered, Ask } from './engine-media.ts';

// engine-serve.ts's Rate and At, said again here as engine-serve.ts imports this module
type Rate = { num: number; den: number };
type At = { frame: number; rate: Rate };

/** Past this share of a second's frames skipped or late, the second is heavy. */
const HEAVY = 0.1;
/** How long the preview rests before a bake starts. */
const REST_MS = 600;
/** Baked frames fetched ahead of the one playing. */
const AHEAD = 4;
/** Seconds ahead of a resting playhead whose page frames are baked before they are played. */
const AHEAD_S = 5;

export type Baker = {
  /** A frame playing was drawn: `skipped`, frames the clock passed over before it; `late`, its pages had not come. */
  played(frame: number, rate: Rate, skipped: number, late: boolean): void;
  /** Shows frame `at` from its bake when it is baked; false when it is to be drawn. */
  show(at: At): Promise<boolean>;
  /** The preview rests at `frame` (paused, or a still drawn): after a moment, the page frames ahead of it and the heavy
   * seconds are baked. */
  rest(frame: number, rate: Rate): void;
  /** Anything that changes what frames draw (a load, a solo): what was known of the old one goes. */
  forget(): void;
  /** Stops a bake going on. */
  stop(): void;
};

type Size = { width: number; height: number; frames: number };

export function baker(ask: (req: Ask, bytes?: Uint8Array) => Promise<Answered>, exactly: (req: Ask) => Promise<Answered>, base: string): Baker {
  const url = (p: string) => new URL(p, base).href;
  /** Frames counted and frames skipped or late, by second. */
  const seconds = new Map<number, { frames: number; slow: number }>();
  const heavy = new Set<number>();
  /** Each baked frame's key, by frame (this composition, these files). */
  const keys = new Map<number, string>();
  /** Keys whose file was found damaged: baked again, whatever is there. */
  const damaged = new Set<string>();
  /** Frames known to show no page: not baked ahead. */
  const plain = new Set<number>();
  /** Files fetched ahead, by key. */
  const fetched = new Map<string, Promise<Uint8Array | null>>();
  let size: Size | null = null;
  let stamp: Promise<string> | null = null;
  let stampWas = '';
  let gen = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stampNow = () =>
    (stamp ??= fetch(url('/api/baked-stamp'))
      .then((r) => r.json() as Promise<{ stamp?: string }>)
      .then((j) => j.stamp ?? '')
      .catch(() => ''));
  const sizeNow = async () => {
    if (size) return size;
    const meta = (await ask({ op: 'meta' })).answer as Size | null;
    return (size = meta ? { width: Math.round(meta.width), height: Math.round(meta.height), frames: meta.frames } : null);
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
    clearTimeout(timer);
  };

  /** Bakes frame `frame` unless it is baked; `pagesOnly`, only when it shows a page. False when the bake stops. */
  async function bakeFrame(frame: number, rate: Rate, stampNow: string, run: number, pagesOnly: boolean): Promise<boolean> {
    if (keys.has(frame) || (pagesOnly && plain.has(frame))) return true;
    const at: At = { frame, rate };
    const named = (await ask({ op: 'key', at, stamp: stampNow })).answer as { key?: string; pages?: number } | null;
    const key = named?.key;
    if (!key || run !== gen) return false;
    if (pagesOnly && !named.pages) {
      plain.add(frame);
      return true;
    }
    // baked before (another session, or a frame that draws as another)
    if (!damaged.has(key) && (await fileOf(key))) {
      keys.set(frame, key);
      return true;
    }
    fetched.delete(key);
    const read = await exactly({ op: 'pixels', at });
    const got = read.answer as { width?: number; error?: string } | null;
    if (!read.bytes || !got?.width || run !== gen) return false;
    const name = `${key}.rgba.z`;
    const file = (await ask({ op: 'encode', name, width: got.width }, read.bytes)).bytes;
    if (!file || run !== gen) return false;
    const put = await fetch(url(`/baked/engine/${name}`), { method: 'PUT', body: file as BufferSource }).catch(() => null);
    if (!put?.ok) return false;
    keys.set(frame, key);
    damaged.delete(key);
    fetched.set(key, Promise.resolve(file));
    // a long bake holds no more than the frames played next in memory
    if (fetched.size > 4 * AHEAD) fetched.delete(fetched.keys().next().value!);
    return true;
  }

  async function bake(from: number, rate: Rate, run: number) {
    const fps = rate.num / rate.den;
    // the project's files as they are now: a clip replaced since, and every key known before names an old frame
    stamp = null;
    const s = await stampNow();
    if (s !== stampWas) {
      keys.clear();
      fetched.clear();
      plain.clear();
      stampWas = s;
    }
    const dims = await sizeNow();
    if (!dims) return;
    // where a play from here starts: its page frames first
    const ahead = Math.min(dims.frames, from + Math.ceil(AHEAD_S * fps));
    for (let frame = Math.max(0, from); frame < ahead; frame++) if (!(await bakeFrame(frame, rate, s, run, true))) return;
    const order = [...heavy].sort((a, b) => Math.abs(a - from / fps) - Math.abs(b - from / fps));
    for (const second of order) {
      const first = Math.ceil(second * fps - 1e-9);
      const end = Math.min(dims.frames, Math.ceil((second + 1) * fps - 1e-9));
      for (let frame = first; frame < end; frame++) if (!(await bakeFrame(frame, rate, s, run, false))) return;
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
      const key = keys.get(at.frame);
      if (!key) return false;
      const dims = await sizeNow();
      if (!dims) return false;
      // the next frames' files on their way while this one shows
      for (let k = 1; k <= AHEAD; k++) {
        const next = keys.get(at.frame + k);
        if (next) void fileOf(next);
      }
      const file = await fileOf(key);
      fetched.delete(key);
      if (file) {
        const a = await ask({ op: 'show', name: `${key}.rgba.z`, ...dims }, file);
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
    forget() {
      stop();
      seconds.clear();
      heavy.clear();
      keys.clear();
      fetched.clear();
      damaged.clear();
      plain.clear();
      size = null;
      stamp = null;
      stampWas = '';
    },
    stop,
  };
}
