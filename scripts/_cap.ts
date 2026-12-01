// one page, teaser: time per frame for renderFrameIndex, Playwright screenshot, and raw CDP captureScreenshot variants
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cap-'));
fs.cpSync('examples/tobs', dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(dir);
const server = await listen(createStageHandler(ctx.project), 0);
const b = await chromium.launch({ args: (process.env.ARGS || '').split(' ').filter(Boolean) });
const c = ctx.project.compiled({ composition: 'teaser' });
const p = await b.newPage({ viewport: { width: c.meta.width, height: c.meta.height } });
await p.goto(`http://127.0.0.1:${(server.address() as any).port}/runtime/stage.html?composition=teaser`);
await p.evaluate(() => window.ready);
const cdp = await p.context().newCDPSession(p);
const N = 60, step = Math.floor(c.frames / N);
const variants: Record<string, (n: number) => Promise<number>> = {
  playwright: async () => (await p.screenshot({ type: 'jpeg', quality: 95 })).length,
  cdp: async () => ((await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95 })) as any).data.length,
  cdpFast: async () => ((await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, optimizeForSpeed: true } as any)) as any).data.length,
  cdpWebpFast: async () => ((await cdp.send('Page.captureScreenshot', { format: 'webp', quality: 95, optimizeForSpeed: true } as any)) as any).data.length,
};
for (const [name, shot] of Object.entries(variants)) {
  let tr = 0, ts = 0, bytes = 0;
  for (let k = 0; k < N; k++) {
    const t0 = performance.now();
    await p.evaluate((x) => window.renderFrameIndex(x), k * step);
    const t1 = performance.now();
    bytes += await shot(k);
    ts += performance.now() - t1;
    tr += t1 - t0;
  }
  console.log(name.padEnd(12), 'render', (tr / N).toFixed(1), 'ms  capture', (ts / N).toFixed(1), 'ms  bytes', Math.round(bytes / N));
}
await b.close();
server.close();
