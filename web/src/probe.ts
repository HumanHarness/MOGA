// PROTOTYPE (throwaway): the stage alone, filling the page, for a native app that pictures it itself (WKWebView's
// snapshot) instead of snapdom. Boots MOGA as bench.ts does, loads ?c=<composition> (default moga-promo) into a stage
// that fills the page, then answers the app:
//   window.probeFrame(n)  paints frame n, waits until it is settled, then posts { type: 'framed', n, ms }
//   window.probePlay(t)   plays from t on the stage's clock (each painted frame posts { type: 'time', t })
// Messages go to window.nsh.postMessage (NSH's web view) or, in a plain browser, to the console.
import { start, context, contextOf, registry } from './moga.ts';
import { server } from './serve.ts';
import { flush, PROJECT } from './store.ts';
import { STAGE_URL, stagePayload } from './stage.ts';

const C = new URLSearchParams(location.search).get('c') || 'moga-promo';
type W = Window & { nsh?: { postMessage(s: string): void }; probeFrame(n: number): Promise<void>; probePlay(t: number): void };
const w = window as unknown as W;
const tell = (m: object) => (w.nsh ? w.nsh.postMessage(JSON.stringify(m)) : console.log('probe', JSON.stringify(m)));

async function boot() {
  const t0 = performance.now();
  await start();
  const handle = server({ registry, projectDir: PROJECT, contextOf });
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as { moga?: string; method: string; url: string; headers: Record<string, string>; body?: ArrayBuffer };
    if (d?.moga !== 'request') return;
    const port = e.ports[0]!;
    const closed = new AbortController();
    port.onmessage = (m) => m.data === 'close' && closed.abort();
    handle(
      d,
      {
        head: (status, headers) => port.postMessage({ head: [status, headers] }),
        chunk: (b) => port.postMessage({ chunk: b }),
        end: () => {
          port.postMessage({ end: true });
          void flush();
        },
      },
      closed.signal,
    );
  });
  navigator.serviceWorker.startMessages();
  if (!navigator.serviceWorker.controller) {
    const claimed = new Promise<void>((ok) => navigator.serviceWorker.addEventListener('controllerchange', () => ok(), { once: true }));
    (await navigator.serviceWorker.ready).active?.postMessage('claim');
    await claimed;
  }
  const frame = document.createElement('iframe');
  frame.src = STAGE_URL;
  const loaded = new Promise<void>((ok) => frame.addEventListener('load', () => ok(), { once: true }));
  document.getElementById('stage')!.appendChild(frame);
  await loaded;
  const win = frame.contentWindow! as Window & { renderFrameIndex(n: number): void | Promise<void>; mogaSettled(): Promise<void> };
  const meta = await new Promise<{ duration: number; fps: number; width: number; height: number }>((ok) => {
    const on = (e: MessageEvent) => {
      if (e.source !== win || typeof e.data !== 'string') return;
      const m = JSON.parse(e.data);
      if (m.type === 'loaded') {
        removeEventListener('message', on);
        ok(m);
      }
    };
    addEventListener('message', on);
    win.postMessage(
      JSON.stringify({ type: 'load', ...stagePayload(context().project, { composition: C }), flat: new URLSearchParams(location.search).has('flat'), seq: 1 }),
      '*',
    );
  });
  addEventListener('message', (e) => {
    if (e.source !== win || typeof e.data !== 'string') return;
    const m = JSON.parse(e.data);
    if (m.type === 'time' || m.type === 'ended') tell(m);
  });
  w.probeFrame = async (n: number) => {
    const s = performance.now();
    await win.renderFrameIndex(n);
    await win.mogaSettled();
    tell({ type: 'framed', n, ms: performance.now() - s });
  };
  w.probePlay = (t: number) => win.postMessage(JSON.stringify({ type: 'play', t }), '*');
  tell({ ...meta, type: 'ready', composition: C, frames: Math.round(meta.duration * meta.fps), bootMs: performance.now() - t0 });
}
boot().catch((e) => tell({ type: 'error', message: String((e as Error)?.stack ?? e) }));
