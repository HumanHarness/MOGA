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

  let playing = 0;
  let shown = 0;
  const later = (f: () => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : setTimeout(f, 1000 / 60));
  const play = (from: number, follow: string[]) => {
    const run = ++playing;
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
          await ask({ op: 'draw', at });
          if (run !== playing) return;
          if (frame >= last) {
            playing++;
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
    return shown;
  };
  return {
    ask: async (req, bytes) => {
      if (req.op === 'draw' && typeof (req.at as At | undefined)?.frame === 'number') shown = (req.at as At).frame;
      return ask(req, bytes);
    },
    play,
    pause,
  };
}
