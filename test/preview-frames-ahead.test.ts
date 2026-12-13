// Playing, the frame preview (runtime/preview-frames.ts) starts only reads that arrive before their frame is due: with
// reads taking about 100 ms at 30 fps, the next three frames are already too late and the read-ahead starts past them.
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

const W = 10,
  H = 10;
const id = (n: number) => n.toString(16).padStart(64, '0');

test('playing starts no read that would arrive after its frame', async () => {
  const asked: number[] = [];
  const s = http.createServer((req, res) => {
    const u = new URL(req.url!, 'http://x');
    if (u.pathname === '/memory') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ frames: 2 ** 30 }));
    asked.push(parseInt(u.pathname.split('/').pop()!, 16));
    setTimeout(() => res.writeHead(200).end(Buffer.alloc(Number(u.searchParams.get('bytes')))), 100);
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(s.address() as { port: number }).port}`;
  try {
    const store = previewFrameStore(
      (u) => base + u,
      () => {},
      () => {},
      () => {},
      () => {},
    );
    await new Promise((r) => setTimeout(r, 20));
    const files = Array.from({ length: 30 }, (_, i) => id(i));
    store.update([{ second: 0, segment: 's', fps: 30, width: W, height: H, files }], ['s'], true);
    store.frame(0, 30, true);
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(asked.includes(1), 'with no read timed yet, the next frame is read');
    asked.length = 0;
    store.frame(10, 30, true);
    assert.ok(!asked.includes(11) && !asked.includes(12), String(asked));
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(!asked.includes(11) && !asked.includes(12), String(asked));
    assert.ok(
      asked.some((n) => n >= 13),
      String(asked),
    );
  } finally {
    s.close();
  }
});
