// The frame preview's RAM ring (runtime/preview-frames.ts) holds what MOGA's memory budget gives the stage (ops/memory.ts
// stageFrameBytes, asked of the stage's server at /memory), and never fewer than a few whole frames, so a 4K film baked
// whole still reads ahead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

(globalThis as { ImageData?: unknown }).ImageData ??= class {
  data: Uint8ClampedArray;
  constructor(data: Uint8ClampedArray) {
    this.data = data;
  }
};
const { previewFrameStore } = await import('../runtime/preview-frames.ts');

const W = 100,
  H = 100,
  FRAME = W * H * 4;

/** A stage server that gives `frames` bytes of budget and serves any frame. */
async function server(frames: number) {
  const s = http.createServer((req, res) => {
    const u = new URL(req.url!, 'http://x');
    if (u.pathname === '/memory') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ frames }));
    res.writeHead(200).end(Buffer.alloc(Number(u.searchParams.get('bytes'))));
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  return { s, base: `http://127.0.0.1:${(s.address() as { port: number }).port}` };
}
const tick = () => new Promise((r) => setTimeout(r, 20));

/** Plays 30 frames through a store whose server gives `frames` bytes; how many of them are in RAM at the end. */
async function held(frames: number) {
  const { s, base } = await server(frames);
  try {
    const store = previewFrameStore(
      (u) => base + u,
      () => {},
      () => {},
      () => {},
      () => {},
    );
    await tick(); // its budget arrives
    const files = Array.from({ length: 30 }, (_, i) => i.toString(16).padStart(64, '0'));
    store.update([{ second: 0, segment: 's', fps: 30, width: W, height: H, files }], ['s'], true);
    for (let n = 0; n < 30; n++) {
      store.frame(n, 30, false);
      for (let k = 0; k < 20 && !store.frame(n, 30, false); k++) await tick();
    }
    let inRam = 0;
    for (let n = 29; n >= 0; n--) if (store.frame(n, 30, false)) inRam++;
    return inRam;
  } finally {
    s.close();
  }
}

test('the ring holds what the budget gives it', async () => {
  const n = await held(20 * FRAME);
  assert.ok(n >= 17 && n <= 20, String(n));
});

test('a budget smaller than a few frames still holds a few whole frames', async () => {
  const n = await held(FRAME);
  assert.ok(n >= 6 && n <= 8, String(n));
});
