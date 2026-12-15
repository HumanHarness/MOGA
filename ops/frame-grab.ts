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

/** How long one DevTools call may take; a frame of a heavy page takes well under a second. */
const ANSWER_MS = Number(process.env.MOGA_GRAB_ANSWER_MS) || 30000;

/** A grabber on `url` (a stage page), width × height. Throws where begin-frame control is not offered. With alpha,
 * the page has nothing behind it and each picture is a PNG that keeps what is transparent; without, black is behind it. */
export async function openGrabber(url: string, width: number, height: number, alpha = false): Promise<Grabber> {
  // TRACE (diagnostic only, #1536): MOGA_GRAB_TRACE=<dir> keeps Chromium's log, the page's DevTools events and every
  // begin-frame answer, and writes them to <dir> when a frame has no picture after its first begin-frame
  const traceDir = process.env.MOGA_GRAB_TRACE;
  const t0 = Date.now();
  if (traceDir) (await import('node:fs')).mkdirSync(traceDir, { recursive: true });
  const trace: string[] = [];
  const note = (s: string) => {
    trace.push(`${String(Date.now() - t0).padStart(7)} ${s}`);
    if (trace.length > 4000) trace.splice(0, 1000);
  };
  const dump = async (why: string) => {
    if (!traceDir) return;
    const fs = await import('node:fs');
    const path = await import('node:path');
    fs.mkdirSync(traceDir, { recursive: true });
    const f = path.join(traceDir, `grab-${process.pid}-${t0}-${Date.now() - t0}.log`);
    fs.writeFileSync(f, `${why}\nopened at ${new Date(t0).toISOString()}\n${url}\n${trace.join('\n')}\n`);
    process.stderr.write(`grab trace: ${f}\n`);
  };
  const port = await freePort();
  // one process per grabber (browser, renderer and compositor together): three grabbers then take about the memory
  // of the one browser with three pages they replace, instead of half as much again
  // (not on Windows: there a single-process headless browser never answers its first beginFrame, and every render hangs)
  const single = process.platform === 'win32' ? [] : ['--single-process'];
  const logArgs = traceDir
    ? [
        // read with DEBUG=pw:browser, which puts Chromium's stderr on this process's stderr
        '--enable-logging=stderr',
        '--v=0',
        '--vmodule=headless_web_contents_impl=2,delegated_frame_host=2,frame_sink_manager_impl=2,compositor_frame_sink_support=2,render_widget_host_impl=1,render_widget_host_view_aura=1,display=1,display_scheduler=1,external_begin_frame*=2,gpu_process_host=1',
      ]
    : [];
  const browser: Browser = await launchChromium({
    args: [`--remote-debugging-port=${port}`, '--run-all-compositor-stages-before-draw', ...single, ...logArgs],
  });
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
      if (traceDir && d.method && !/^(Runtime\.consoleAPICalled|Network\.|Page\.screencast)/.test(d.method))
        note(`[event] ${d.method} ${JSON.stringify(d.params).slice(0, 400)}`);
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
    if (traceDir) {
      await send('Target.setDiscoverTargets', { discover: true });
      await call('Page.enable');
      await call('Inspector.enable');
      await call('Page.setLifecycleEventsEnabled', { enabled: true });
    }
    const snapshot = async (why: string) => {
      if (!traceDir) return;
      const ev = (e: string) =>
        send('Runtime.evaluate', { expression: e, returnByValue: true }, sessionId).then(
          (r) => r.result?.value,
          (e) => String(e),
        );
      note(
        `[snapshot ${why}] page ${JSON.stringify(await ev('({ vis: document.visibilityState, ready: document.readyState, href: location.href, w: innerWidth, h: innerHeight, dpr: devicePixelRatio, now: performance.now(), focus: document.hasFocus() })'))}`,
      );
      note(`[snapshot ${why}] target ${JSON.stringify(await send('Target.getTargetInfo', { targetId }).catch((e) => String(e)))}`);
      note(`[snapshot ${why}] frames ${JSON.stringify(await call('Page.getFrameTree').catch((e) => String(e))).slice(0, 1500)}`);
      note(`[snapshot ${why}] processes ${JSON.stringify(await send('SystemInfo.getProcessInfo').catch((e) => String(e)))}`);
    };
    const exp = process.env.MOGA_GRAB_EXPERIMENT || '';
    note(`[experiment] ${exp || 'baseline'}`);
    if (!exp.includes('nometrics')) await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    // behind a composition with no ground: nothing (with alpha), else the black an MP4 shows there (core/ground.ts MATTE)
    await call('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: alpha ? 0 : 1 } });
    if (exp.includes('blankfirst')) {
      // EXPERIMENT (#1536): let the blank page draw its first frame before navigating
      for (let i = 0; i < 200; i++) {
        const r = await call('HeadlessExperimental.beginFrame', { interval: 1000 / 60 });
        note(`[blank begin-frame ${i}] ${r.hasDamage ? 'damage' : 'no damage'}`);
        if (r.hasDamage) break;
      }
    }
    await call('Page.navigate', { url });
    const evaluate = async (expression: string) => {
      const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
      return r.result?.value;
    };
    // the page loads on frames it is given: keep giving them until the stage is up, then wait for its fonts and media
    for (let i = 0; ; i++) {
      const lr = await call('HeadlessExperimental.beginFrame', { interval: 1000 / 60 });
      note(`[load begin-frame ${i}] ${lr.hasDamage ? 'damage' : 'no damage'}`);
      if (await evaluate('!!(window.MOGA && window.ready)').catch(() => false)) break;
      if (i > 2000) throw new Error('the stage page did not load');
      await new Promise((r) => setTimeout(r, 5));
    }
    note('[ready loop done]');
    await evaluate('window.ready');
    note('[window.ready resolved]');
    // an adjustment element's canvas shows its drawing one compositor frame after the paint that drew it
    const settle = Number(await evaluate('window.SETTLE | 0')) || 0;
    // and under begin-frame control its first drawing shows blank: let it draw before the first frame is asked for
    for (let k = 0; k < settle * 3; k++)
      note(`[settle ${k}] ${(await call('HeadlessExperimental.beginFrame', { interval: 1000 / 60 })).hasDamage ? 'damage' : 'no damage'}`);
    await snapshot('opened');
    let traced = false;
    return {
      errors,
      async frame(n, quality) {
        await diag.span('render.paint', () => evaluate(`window.renderFrameIndex(${Math.floor(n)})`));
        // A begin-frame that asks for a screenshot comes back with one whenever the display drew, unchanged page or
        // not: on Linux, every begin-frame of 15 example compositions (2,700, JPEG and PNG) brought its picture at the
        // first try (#1536). One without a picture means the display drew nothing, so the picture before it is not
        // this frame: the frame is asked for until the display draws it, and fails, saying so, if it never does. With
        // settle frames, the last picture among them is the frame.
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
          note(`[frame ${n} begin-frame ${k}] ${answers[answers.length - 1]}`);
          if (traceDir && !r.screenshotData && k === 0 && !traced) await snapshot(`frame ${n} missed`);
          if (traceDir && !r.screenshotData && k === 200 && !traced) {
            traced = true;
            await snapshot(`frame ${n} still missing`);
            await dump(`frame ${n}: 200 begin-frames without a picture`);
          }
          if (r.screenshotData) pic = Buffer.from(r.screenshotData, 'base64');
          if (k < settle) continue;
          if (pic) {
            if (k > settle) note(`[frame ${n}] picture after ${k + 1} begin-frames`);
            return pic;
          }
          if (Date.now() > until) break;
        }
        const told = answers.length > 8 ? [...answers.slice(0, 4), `… ${answers.length - 8} more …`, ...answers.slice(-4)] : answers;
        throw new Error(
          `no picture for frame ${n}: the display drew nothing in ${ANSWER_MS / 1000} s (begin-frames: ${told.join(', ')}${errors.length ? `; page errors: ${errors.slice(-3).join(' | ')}` : ''})`,
        );
      },
      async close() {
        if (traced || process.env.MOGA_GRAB_TRACE_ALL) await dump(traced ? 'closed after a stall' : 'closed (healthy)');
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
