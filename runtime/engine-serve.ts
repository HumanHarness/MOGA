// The engine answering the engine protocol (engine/src/protocol.rs) in a browser: its Wasm build drawing over WebGPU
// to the canvas it is given (an OffscreenCanvas in the engine worker, runtime/engine-worker.ts; a page's canvas where
// a web view has no worker that can draw), one request at a time. On top of the protocol it keeps the one thing a
// host needs a clock for, playing: from a frame, drawing each frame as its time comes and saying which it drew.
// docs/decisions/web.md, sections 1 and 2.

/** Frames a second as a fraction: 29.97 is 30000/1001. */
export type Rate = { num: number; den: number };
/** Frame `frame` of a film at `rate`: how every time is said to the engine. */
export type At = { frame: number; rate: Rate };
/** A request of the protocol, tagged by `op`. */
export type Ask = { op: string } & Record<string, unknown>;
export type Answered = { answer: any; bytes?: Uint8Array };
/** What playing says: each frame it drew (with the boxes of the elements followed), and that it reached the end. */
export type PlayEvent = { moga: 'time'; frame: number; boxes?: unknown } | { moga: 'ended'; frame: number };
/** The composition loaded, as `meta` answers it. */
export type Meta = {
  width: number;
  height: number;
  rate: Rate;
  frames: number;
  duration: number;
};

type Wasm = {
  default(): Promise<unknown>;
  createEngine(target?: OffscreenCanvas | HTMLCanvasElement): Promise<{
    handle(request: string, bytes?: Uint8Array): Promise<{ json: string; bytes?: Uint8Array }>;
  }>;
};

export type EngineServer = {
  ask(req: Ask, bytes?: Uint8Array): Promise<Answered>;
  /** Plays from frame `from`, following the elements named; each frame drawn is said through `emit`. */
  play(from: number, follow: string[]): void;
  /** Stops playing; answers the frame last drawn. */
  pause(): number;
};

/** Opens the engine on `target` (none: headless, frames only read back). Throws where there is no WebGPU. */
export async function serveEngine(target: OffscreenCanvas | HTMLCanvasElement | undefined, emit: (e: PlayEvent) => void): Promise<EngineServer> {
  if (!('gpu' in navigator)) throw new Error('this browser has no WebGPU');
  const pkg = (await import('/engine/pkg/moga_gpu.js' as string)) as Wasm;
  await pkg.default();
  const engine = await pkg.createEngine(target);
  // one request at a time: the engine is borrowed for the whole of each, a read back included
  let queue: Promise<unknown> = Promise.resolve();
  const ask = (req: Ask, bytes?: Uint8Array): Promise<Answered> => {
    const run = queue.then(async () => {
      const a = await engine.handle(JSON.stringify(req), bytes);
      return {
        answer: JSON.parse(a.json),
        ...(a.bytes ? { bytes: a.bytes } : {}),
      };
    });
    queue = run.catch(() => {});
    return run;
  };

  // <Html> pages: a drawn frame names the pages it wanted (`pages`); those still owed a frame are drawn by the page
  // server (server/pages.ts, CEF in a process of its own) and handed back (`outside`). Never waited for: playing
  // draws its next frame with what has come, and a still frame is drawn again when its pages land.
  type Wanted = { key: string; owed: boolean };
  let paging = false;
  let noPages = '';
  let lastAt: At | null = null;
  const pagesUrl = new URL('/api/pages', location.href).href;
  // how the pages keep up while playing: frames drawn with pages, and those shown with every page at its time (at
  // some draw); the time to fetch pages and to hand them to the engine. Read as `mogaPages` in the engine's worker.
  const stats = { frames: 0, onTime: 0, asks: 0, fetchMs: 0, handMs: 0, bytes: 0 };
  (globalThis as { mogaPages?: typeof stats }).mogaPages = stats;
  let counted = -1;
  let onTimeAt = -1;
  const ahead = (p: Wanted) => {
    const w = p as Wanted & { t: number; fps: number; frame: number };
    return { ...w, t: w.t + 1 / w.fps, frame: w.frame + 1 };
  };
  let tries = 0;
  const askPages = async (pages: Wanted[], at: At) => {
    if (paging || noPages || (!playingNow && !pages.some((p) => p.owed))) return;
    paging = true;
    try {
      const began = performance.now();
      const res = await fetch(pagesUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // playing, a page is asked for the frame after: its answer lands while this one shows, in time for the next
        body: JSON.stringify({ pages: playingNow ? pages.map(ahead) : pages, budget: playingNow ? 12 : 120 }),
      });
      const buf = new Uint8Array(await res.arrayBuffer());
      const view = new DataView(buf.buffer);
      const n = view.getUint32(0, true);
      const head = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + n))) as {
        error?: string;
        pages?: { key: string; frame: number; width: number; height: number; offset: number; len: number }[];
        errors?: { key: string; error: string }[];
      };
      if (head.error) {
        noPages = head.error;
        console.warn(`moga: ${head.error}`);
        return;
      }
      const bytes = buf.subarray(8 + n);
      const fetched = performance.now();
      stats.asks++;
      stats.fetchMs += fetched - began;
      stats.bytes += bytes.length;
      for (const p of head.pages ?? [])
        await ask({ op: 'outside', key: p.key, frame: p.frame, width: p.width, height: p.height }, bytes.slice(p.offset, p.offset + p.len));
      stats.handMs += performance.now() - fetched;
      for (const e of head.errors ?? []) console.warn(`moga: html ${e.key}: ${e.error}`);
      // the frame still shown is drawn again with its pages: a still one with whatever came, a playing one when a page
      // came at its time (an older picture waits for the next frame)
      const came = head.pages ?? [];
      if (lastAt === at && (isPlaying() ? came.some((p) => p.frame === at.frame) : came.length > 0)) await drawPaged(at);
      // a still frame whose pages have not come yet (a page still loading) asks again, a while
      if (!playingNow && lastAt === at && !came.some((p) => p.frame === at.frame) && tries < 100) {
        tries++;
        setTimeout(() => lastAt === at && !playingNow && void askPages(pages, at), 30);
      }
    } catch (e) {
      noPages = String(e);
    } finally {
      paging = false;
    }
  };
  const drawPaged = async (at: At) => {
    if (lastAt?.frame !== at.frame) tries = 0;
    lastAt = at;
    const a = await ask({ op: 'draw', at });
    const pages = (a.answer as { pages?: Wanted[] } | null)?.pages;
    if (pages && playingNow) {
      if (counted !== at.frame) {
        counted = at.frame;
        stats.frames++;
      }
      if (onTimeAt !== at.frame && !pages.some((p) => p.owed)) {
        onTimeAt = at.frame;
        stats.onTime++;
      }
    }
    if (pages) void askPages(pages, at);
    return a;
  };

  let playing = 0;
  let playingNow = false;
  const isPlaying = () => playingNow;
  let shown = 0;
  const later = (f: () => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : setTimeout(f, 1000 / 60));
  const play = (from: number, follow: string[]) => {
    const run = ++playing;
    playingNow = true;
    void ask({ op: 'meta' }).then(({ answer }) => {
      const meta = answer as Meta | null;
      if (!meta || run !== playing) return;
      const { rate } = meta;
      const last = Math.max(0, meta.frames - 1);
      const t0 = performance.now();
      let drawn = -1;
      const tick = async () => {
        if (run !== playing) return;
        const frame = Math.min(last, from + Math.floor(((performance.now() - t0) / 1000) * (rate.num / rate.den)));
        if (frame !== drawn) {
          drawn = shown = frame;
          const at: At = { frame, rate };
          await drawPaged(at);
          if (run !== playing) return;
          if (frame >= last) {
            playing++;
            playingNow = false;
            return emit({ moga: 'ended', frame });
          }
          const boxes = follow.length ? (await ask({ op: 'boxes', at, ids: follow })).answer : undefined;
          if (run !== playing) return;
          emit(boxes ? { moga: 'time', frame, boxes } : { moga: 'time', frame });
        }
        later(() => void tick());
      };
      void tick();
    });
  };
  const pause = () => {
    playing++;
    playingNow = false;
    return shown;
  };
  return {
    ask: async (req, bytes) => {
      if (req.op === 'draw' && typeof (req.at as At | undefined)?.frame === 'number') {
        shown = (req.at as At).frame;
        return drawPaged(req.at as At);
      }
      return ask(req, bytes);
    },
    play,
    pause,
  };
}
