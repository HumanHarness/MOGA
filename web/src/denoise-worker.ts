// The denoiser's own worker (web/src/denoise-job.ts starts it): the model runs here, a second of sound per message, so
// MOGA's worker, which answers the Studio and the stage, is never held while a network works. It holds the Wasm build
// (engine/denoise/pkg) and the model it was handed; the sound itself stays with MOGA's worker, which reads and writes it.

type Wasm = {
  default: () => Promise<unknown>;
  DenoiseModel: { deepFilterNet3(config: Uint8Array, enc: Uint8Array, erbDec: Uint8Array, dfDec: Uint8Array): Model; rnnoise(): Model };
  DenoiseBlock: new (model: Model, reduce: number, k: number, total: number, same: boolean) => Block;
  blocks(total: number): number;
  blockFrom(k: number, total: number): number;
  blockTo(k: number, total: number): number;
  blockStart(k: number): number;
  fade(over: Float32Array, head: Float32Array): Float32Array;
};
type Model = { free(): void };
type Block = { start(): number; push(pcm: Float32Array): Float32Array; finish(): Float32Array; head(): Float32Array; past(): Float32Array; free(): void };

/** What MOGA's worker asks, one at a time: the model, how a sound of `total` frames is cut into blocks, then each
 * block in order (`block`, its input a second at a time, `finish`). */
export type DenoiseAsk =
  | { op: 'model'; model: 'deepFilterNet3' | 'rnnoise'; files?: [Uint8Array, Uint8Array, Uint8Array, Uint8Array] }
  | { op: 'plan'; total: number }
  | { op: 'block'; model: 'deepFilterNet3' | 'rnnoise'; reduce: number; k: number; total: number; same: boolean }
  | { op: 'push'; pcm: Float32Array }
  | { op: 'finish' };
/**
 * plan: each block's input frames [from, to) and the frame it starts at in the file;
 * block: the sample its own output is written from;
 * push, finish: its own output, in order; finish also its first samples faded in over what the block before ran past
 * its end, to write at the block's start (none for the first block).
 */
export type DenoiseAnswer = {
  blocks?: { from: number; to: number; at: number }[];
  start?: number;
  own?: Float32Array;
  head?: Float32Array;
};

let wasm: Promise<Wasm> | undefined;
const models = new Map<string, Model>();
let block: Block | undefined;
/** What the block before ran past its end, which the next one's start fades in over. */
let over: Float32Array | null = null;

async function answer(a: DenoiseAsk): Promise<DenoiseAnswer> {
  const w = await (wasm ??= import('/engine/denoise/pkg/moga_denoise.js' as string).then(async (m: Wasm) => (await m.default(), m)));
  switch (a.op) {
    case 'model':
      if (!models.has(a.model)) models.set(a.model, a.files ? w.DenoiseModel.deepFilterNet3(...a.files) : w.DenoiseModel.rnnoise());
      return {};
    case 'plan': {
      over = null;
      const n = w.blocks(a.total);
      return { blocks: Array.from({ length: n }, (_, k) => ({ from: w.blockFrom(k, a.total), to: w.blockTo(k, a.total), at: w.blockStart(k) })) };
    }
    case 'block': {
      const m = models.get(a.model);
      if (!m) throw new Error(`no ${a.model} handed over`);
      block?.free();
      block = new w.DenoiseBlock(m, a.reduce, a.k, a.total, a.same);
      return { start: block.start() };
    }
    case 'push':
      if (!block) throw new Error('no block started');
      return { own: block.push(a.pcm) };
    case 'finish': {
      if (!block) throw new Error('no block started');
      const own = block.finish();
      const head = over ? w.fade(over, block.head()) : undefined;
      over = block.past();
      block.free();
      block = undefined;
      return head ? { own, head } : { own };
    }
  }
}

// in order: each waits for the one before
let last: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent<{ id: number; ask: DenoiseAsk }>) => {
  const { id, ask } = e.data;
  last = last.then(() =>
    answer(ask).then(
      (got) => {
        const moved = [got.own, got.head].filter((x): x is Float32Array => !!x).map((x) => x.buffer);
        (self as unknown as Worker).postMessage({ id, got }, moved);
      },
      (err: unknown) => (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) }),
    ),
  );
};
