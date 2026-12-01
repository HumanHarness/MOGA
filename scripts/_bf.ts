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
const b = await chromium.launch({ args: ['--remote-debugging-port=9333', ...(process.env.ARGS || '').split(' ').filter(Boolean)] });
const c = ctx.project.compiled({ composition: 'teaser' });
const ver = await fetch('http://127.0.0.1:9333/json/version').then((r) => r.json());
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map<number, [(v: any) => void, (e: any) => void]>();
ws.onmessage = (m) => {
  const d = JSON.parse(String(m.data));
  if (d.id && waiting.has(d.id)) {
    const [ok, no] = waiting.get(d.id)!;
    waiting.delete(d.id);
    d.error ? no(new Error(JSON.stringify(d.error))) : ok(d.result);
  }
};
const send = (method: string, params: any = {}, sessionId?: string) =>
  new Promise<any>((ok, no) => {
    const i = ++id;
    waiting.set(i, [ok, no]);
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
const W = Number(process.env.W || 3), N = 90;
const port = (server.address() as any).port;
const t00 = performance.now();
const pw = async () => {
  const pages = await Promise.all(Array.from({ length: W }, async () => {
    const p = await b.newPage({ viewport: { width: c.meta.width, height: c.meta.height } });
    await p.goto(`http://127.0.0.1:${port}/runtime/stage.html?composition=teaser`);
    await p.evaluate(() => window.ready);
    return p;
  }));
  const t0 = performance.now();
  await Promise.all(pages.map(async (p, w) => {
    for (let k = w; k < N * W; k += W) {
      await p.evaluate((x) => window.renderFrameIndex(x), k % c.frames);
      await p.screenshot({ type: 'jpeg', quality: 95 });
    }
  }));
  return (N * W) / ((performance.now() - t0) / 1000);
};
const bf = async () => {
  const sessions = await Promise.all(Array.from({ length: W }, async () => {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId, enableBeginFrameControl: true, width: c.meta.width, height: c.meta.height });
    const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Emulation.setDeviceMetricsOverride', { width: c.meta.width, height: c.meta.height, deviceScaleFactor: 1, mobile: false }, s);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/runtime/stage.html?composition=teaser` }, s);
    const ev = (expr: string) => send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s);
    for (let i = 0; i < 400; i++) {
      await send('HeadlessExperimental.beginFrame', { interval: 16.6 }, s).catch(() => {});
      const r = await ev('window.MOGA && window.MOGA.compiled ? 1 : 0').catch(() => ({ result: { value: 0 } }));
      if (r.result?.value) break;
    }
    await ev('window.ready');
    return { s, ev };
  }));
  const t0 = performance.now();
  await Promise.all(sessions.map(async ({ s, ev }, w) => {
    for (let k = w; k < N * W; k += W) {
      await ev(`window.renderFrameIndex(${k % c.frames})`);
      await send('HeadlessExperimental.beginFrame', { interval: 16.6, screenshot: { format: 'jpeg', quality: 95 } }, s);
    }
  }));
  return (N * W) / ((performance.now() - t0) / 1000);
};
console.log(process.env.MODE, 'workers', W, 'fps', (process.env.MODE === 'bf' ? await bf() : await pw()).toFixed(1));
ws.close();
await b.close();
server.close();
