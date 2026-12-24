// The engine worker (docs/decisions/web.md, section 2): MOGA's engine, its Wasm build over WebGPU, in a worker of its
// own, drawing into the OffscreenCanvas the page transferred to it, so a heavy frame never stalls the page. Not the
// kernel's worker (web/src/engine-worker.ts, which runs MOGA's operations); this one only draws. It answers the
// engine protocol (engine/src/protocol.rs) through runtime/engine-serve.ts; runtime/engine-client.ts is the page's side.
//   page → { moga: 'open', canvas?, opts? } (the canvas transferred)   ← { moga: 'opened' } or { moga: 'failed', error }
//   page → { id, ask, bytes? }                                   ← { id, answer, bytes? } (bytes transferred)
//   page → { moga: 'play', from, follow, playId? }               ← { moga: 'time', frame, boxes?, playId? }…, { moga: 'ended', frame, playId? }
//                                                                ← { moga: 'unplayable', src, error } (whenever a clip cannot be decoded)
//                                                                ← { moga: 'lost', error } (the graphics device is gone)
//   page → { moga: 'pause' }                                     ← { moga: 'paused', frame }
//   page → { moga: 'pages-drawn', id, drawn, errors }            ← { moga: 'draw-pages', id, pages, budget, shim? }
//     (`<Html>` pages drawn on the page's thread with HTML-in-Canvas, runtime/engine-pages.ts; the bitmaps transferred)
import { serveEngine, type Ask, type DrawPages, type EngineOptions, type EngineServer } from './engine-serve.ts';
import type { PagesDrawn } from './engine-pages.ts';

type In =
  | { moga: 'open'; canvas?: OffscreenCanvas; opts?: EngineOptions }
  | { moga: 'play'; from: number; follow: string[]; playId?: number }
  | { moga: 'pause' }
  | { id: number; ask: Ask; bytes?: Uint8Array }
  | ({ moga: 'pages-drawn'; id: number } & PagesDrawn);

const me = globalThis as unknown as {
  postMessage(m: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<In>) => void) | null;
};
let server: Promise<EngineServer> | null = null;

// pages the page's thread is drawing, by ask; the shim goes with the first ask only
const drawing = new Map<number, (d: PagesDrawn) => void>();
let pageAsks = 0;
let shimSent = false;
const drawPages: DrawPages = (pages, budget, shim, signal) =>
  new Promise((resolve) => {
    const id = pageAsks++;
    const cancel = () => {
      drawing.delete(id);
      me.postMessage({ moga: 'cancel-pages', id });
      resolve({ drawn: [], errors: [] });
    };
    if (signal?.aborted) return cancel();
    me.postMessage({ moga: 'draw-pages', id, pages, budget, background: !!signal, ...(shimSent ? {} : { shim }) });
    signal?.addEventListener('abort', cancel, { once: true });
    drawing.set(id, (result) => {
      signal?.removeEventListener('abort', cancel);
      resolve(result);
    });
    shimSent = true;
  });

me.onmessage = async (e) => {
  const m = e.data;
  if ('moga' in m && m.moga === 'pages-drawn') {
    const receive = drawing.get(m.id);
    if (receive) receive({ drawn: m.drawn, errors: m.errors });
    else for (const d of m.drawn) d.bitmap.close();
    return drawing.delete(m.id);
  }
  if ('moga' in m && m.moga === 'open') {
    server = serveEngine(m.canvas, (ev) => me.postMessage(ev), m.opts, drawPages);
    return server.then(
      () => me.postMessage({ moga: 'opened' }),
      (err: unknown) =>
        me.postMessage({
          moga: 'failed',
          error: err instanceof Error ? err.message : String(err),
        }),
    );
  }
  if (!server) return;
  const s = await server;
  if ('moga' in m && m.moga === 'play') return s.play(m.from, m.follow, m.playId);
  if ('moga' in m && m.moga === 'pause') return me.postMessage({ moga: 'paused', frame: s.pause() });
  if ('id' in m) {
    const a = await s.ask(m.ask, m.bytes).catch(
      (err: unknown) =>
        ({
          answer: { error: err instanceof Error ? err.message : String(err) },
        }) as { answer: unknown; bytes?: Uint8Array },
    );
    me.postMessage({ id: m.id, ...a }, a.bytes ? [a.bytes.buffer as ArrayBuffer] : []);
  }
};
