// Frame capture for renders (DP4): a stage page whose compositor draws only when asked. Each capture asks headless
// Chromium for exactly one frame after the stage has painted frame n (HeadlessExperimental.beginFrame), and gets
// that frame's pixels with it, so no capture waits on a display clock or races one. Measured on the example films:
// the same pixels as a page screenshot; renders about 45 % faster (pnpm bench, three grabbers against three pages).
//
// The compositor of one headless browser serves every page, and begin-frame control holds it for one page at a
// time, so each grabber is its own browser. Spoken to over the DevTools protocol directly: Playwright's pages cannot
// be put under begin-frame control.
import net from 'node:net';
import type { Browser } from 'playwright';
import * as diag from '../runtime/diag.ts';
import { launchChromium } from './chromium.ts';
export { MATTE } from '../core/ground.ts';

export type Grabber = {
  /** Paints frame n and returns its picture (JPEG at quality; a PNG with its transparency for a grabber opened with alpha). */
  frame(n: number, quality: number): Promise<Buffer>;
  errors: string[];
  close(): Promise<void>;
};

const freePort = () =>
  new Promise<number>((ok, fail) => {
    const s = net.createServer();
    s.on('error', fail);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => ok(port));
    });
  });

/** The layer frame() nudges so that every frame has damage: fixed, one pixel, composited, its opacity alternating
 * between two values whose share of a pixel (at most 0.0002 × 255 ≈ 0.05 of a level) rounds away. */
const TICK = `(() => {
  const d = document.createElement('div');
  d.setAttribute('aria-hidden', 'true');
  d.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;background:#fff;pointer-events:none;will-change:opacity;z-index:2147483647;opacity:0.0001';
  document.documentElement.appendChild(d);
  let on = false;
  window.__mogaTick = () => { on = !on; d.style.opacity = on ? '0.0002' : '0.0001'; };
})()`;

/** How long one DevTools call may take; a frame of a heavy page takes well under a second. */
const ANSWER_MS = Number(process.env.MOGA_GRAB_ANSWER_MS) || 30000;

/** A grabber on `url` (a stage page), width × height. Throws where begin-frame control is not offered. With alpha,
 * the page has nothing behind it and each picture is a PNG that keeps what is transparent; without, black is behind it. */
export async function openGrabber(url: string, width: number, height: number, alpha = false): Promise<Grabber> {
  const port = await freePort();
  // one process per grabber (browser, renderer and compositor together): three grabbers then take about the memory
  // of the one browser with three pages they replace, instead of half as much again
  // (not on Windows: there a single-process headless browser never answers its first beginFrame, and every render hangs)
  const single = process.platform === 'win32' ? [] : ['--single-process'];
  const browser: Browser = await launchChromium({ args: [`--remote-debugging-port=${port}`, '--run-all-compositor-stages-before-draw', ...single] });
  let ws: WebSocket | null = null;
  try {
    const { webSocketDebuggerUrl } = (await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json())) as { webSocketDebuggerUrl: string };
    const sock = new WebSocket(webSocketDebuggerUrl);
    ws = sock;
    await new Promise<void>((ok, fail) => {
      sock.onopen = () => ok();
      sock.onerror = () => fail(new Error('cannot reach the render browser'));
    });
    let id = 0;
    const waiting = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();
    const errors: string[] = [];
    sock.onmessage = (m) => {
      const d = JSON.parse(String(m.data));
      if (d.method === 'Runtime.exceptionThrown') errors.push(String(d.params.exceptionDetails?.exception?.description ?? d.params.exceptionDetails?.text));
      const w = d.id && waiting.get(d.id);
      if (!w) return;
      waiting.delete(d.id);
      if (d.error) w.fail(new Error(`${d.error.message}`));
      else w.ok(d.result);
    };
    sock.onclose = () => waiting.forEach((w) => w.fail(new Error('the render browser closed')));
    // a browser that stops answering (a beginFrame that never comes back) fails the call instead of hanging the
    // render: while opening, that makes the render fall back to screenshots; later, the frame is retried on a fresh page
    const send = (method: string, params: object = {}, sessionId?: string) =>
      new Promise<any>((ok, fail) => {
        const i = ++id;
        const timer = setTimeout(() => {
          waiting.delete(i);
          fail(new Error(`the render browser did not answer ${method} in ${ANSWER_MS / 1000} s`));
        }, ANSWER_MS);
        waiting.set(i, { ok: (v) => (clearTimeout(timer), ok(v)), fail: (e) => (clearTimeout(timer), fail(e)) });
        sock.send(JSON.stringify({ id: i, method, params, sessionId }));
      });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', enableBeginFrameControl: true, width, height });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method: string, params: object = {}) => send(method, params, sessionId);
    await call('Runtime.enable');
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    // behind a composition with no ground: nothing (with alpha), else the black an MP4 shows there (core/ground.ts MATTE)
    await call('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: alpha ? 0 : 1 } });
    await call('Page.navigate', { url });
    const evaluate = async (expression: string) => {
      const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
      return r.result?.value;
    };
    // the page loads on frames it is given: keep giving them until the stage is up, then wait for its fonts and media
    for (let i = 0; ; i++) {
      await call('HeadlessExperimental.beginFrame', { interval: 1000 / 60 });
      if (await evaluate('!!(window.MOGA && window.ready)').catch(() => false)) break;
      if (i > 2000) throw new Error('the stage page did not load');
      await new Promise((r) => setTimeout(r, 5));
    }
    await evaluate('window.ready');
    // an adjustment element's canvas shows its drawing one compositor frame after the paint that drew it
    const settle = Number(await evaluate('window.SETTLE | 0')) || 0;
    // and under begin-frame control its first drawing shows blank: let it draw before the first frame is asked for
    for (let k = 0; k < settle * 3; k++) await call('HeadlessExperimental.beginFrame', { interval: 1000 / 60 });
    // A begin-frame draws, and brings its picture, only when something on the page changed: on Windows one for a frame
    // that looks like the frame before it comes back with no damage and no picture, however often it is asked (#1536).
    // So each frame also nudges a one-pixel layer whose opacity is too low to change any pixel (about a twentieth
    // of one level) but is still a change the compositor draws: every frame then has damage, and a begin-frame without a
    // picture always means the display has not drawn this frame yet.
    await evaluate(TICK);
    return {
      errors,
      async frame(n, quality) {
        await diag.span('render.paint', () => evaluate(`Promise.resolve(window.renderFrameIndex(${Math.floor(n)})).then(() => window.__mogaTick())`));
        // With the tick every frame has damage, so a begin-frame without a picture means the display has not drawn this
        // frame yet, never that it looks like the last one: the frame is asked for until it is drawn, and fails, saying
        // so, if it never is. With settle frames, the last picture among them is the frame.
        let pic: Buffer | null = null;
        // what each begin-frame answered, for the error when none brings a picture
        const answers: string[] = [];
        const until = Date.now() + ANSWER_MS;
        // a PNG is compressed for speed (lossless either way: the same pixels in about twice the bytes, and transparent
        // renders 8-16 % faster, pnpm bench:export)
        for (let k = 0; ; k++) {
          const r = await diag.span('render.grab', () =>
            call('HeadlessExperimental.beginFrame', {
              interval: 1000 / 60,
              screenshot: alpha ? { format: 'png', optimizeForSpeed: true } : { format: 'jpeg', quality },
            }),
          );
          answers.push(`${r.hasDamage ? 'damage' : 'no damage'}${r.screenshotData ? ' + picture' : ''}`);
          if (r.screenshotData) pic = Buffer.from(r.screenshotData, 'base64');
          if (k < settle) continue;
          if (pic) return pic;
          if (Date.now() > until) break;
        }
        const told = answers.length > 8 ? [...answers.slice(0, 4), `… ${answers.length - 8} more …`, ...answers.slice(-4)] : answers;
        throw new Error(
          `no picture for frame ${n}: the display drew nothing in ${ANSWER_MS / 1000} s (begin-frames: ${told.join(', ')}${errors.length ? `; page errors: ${errors.slice(-3).join(' | ')}` : ''})`,
        );
      },
      async close() {
        sock.close();
        await browser.close().catch(() => {});
      },
    };
  } catch (e) {
    ws?.close();
    await browser.close().catch(() => {});
    throw e;
  }
}
