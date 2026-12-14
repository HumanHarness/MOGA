// The engine worker (docs/decisions/web.md, section 2): MOGA's engine, its Wasm build over WebGPU, in a worker of its
// own, drawing into the OffscreenCanvas the page transferred to it, so a heavy frame never stalls the page. Not the
// kernel's worker (web/src/engine-worker.ts, which runs MOGA's operations); this one only draws. It answers the
// engine protocol (engine/src/protocol.rs) through runtime/engine-serve.ts; runtime/engine-client.ts is the page's side.
//   page → { moga: 'open', canvas?, opts? } (the canvas transferred)   ← { moga: 'opened' } or { moga: 'failed', error }
//   page → { id, ask, bytes? }                                   ← { id, answer, bytes? } (bytes transferred)
//   page → { moga: 'play', from, follow }                        ← { moga: 'time', frame, boxes? }…, { moga: 'ended', frame }
//                                                                ← { moga: 'unplayable', src, error } (whenever a clip cannot be decoded)
//   page → { moga: 'pause' }                                     ← { moga: 'paused', frame }
import { serveEngine, type Ask, type EngineOptions, type EngineServer } from './engine-serve.ts';

type In =
  | { moga: 'open'; canvas?: OffscreenCanvas; opts?: EngineOptions }
  | { moga: 'play'; from: number; follow: string[] }
  | { moga: 'pause' }
  | { id: number; ask: Ask; bytes?: Uint8Array };

const me = globalThis as unknown as {
  postMessage(m: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<In>) => void) | null;
};
let server: Promise<EngineServer> | null = null;

me.onmessage = async (e) => {
  const m = e.data;
  if ('moga' in m && m.moga === 'open') {
    server = serveEngine(m.canvas, (ev) => me.postMessage(ev), m.opts);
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
  if ('moga' in m && m.moga === 'play') return s.play(m.from, m.follow);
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
