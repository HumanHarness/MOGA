// The one write a sandboxed Web preview may ask of the Studio: a frame it baked, kept in the project it shows
// (runtime/app-fetch.ts keepFrame). Reads go through stage-asks.ts.
import { fromBase64 } from '../../core/base64.ts';

/** The load whose stage may keep frames: its project, its number and the view it runs in. */
export type FrameHost = { server: string; seq: number; view: unknown };

const FRAME = /^baked\/(engine|pages)\/[0-9a-f]{32}\.rgba\.z$/;
const MOST = 64 * 1024 * 1024;
/** Writes on their way at once. */
const WRITING = 4;
let writing = 0;

/** Whether `load`, about to be sent, is an ordinary composition of the project: not a market package or a reference. */
export const keepsFrames = (load: object, reference: unknown) => 'tsx' in load && !('package' in load) && !reference;

/** Whether an ask numbered `seq` from `source` is still from the load `host` was bound to. */
export const fromHost = (host: FrameHost | null, now: { source: unknown; server: string; seq: unknown; loadSeq: number }): host is FrameHost =>
  !!host && now.source === host.view && now.server === host.server && now.seq === host.seq && now.loadSeq === host.seq;

/** Keeps the frame at `server` and says so only once storage confirmed these bytes (204). Never forwards a method,
 * a header or another path. */
export function answerFrame(
  m: { id?: unknown; url?: unknown; data?: unknown },
  server: string,
  post: (m: { type: 'fetched'; id: number; status: number }) => void,
) {
  if (!Number.isSafeInteger(m.id)) return;
  const id = m.id as number;
  const reply = (status: number) => post({ type: 'fetched', id, status });
  if (typeof m.url !== 'string' || !FRAME.test(m.url) || typeof m.data !== 'string' || m.data.length > Math.ceil(MOST / 3) * 4) return reply(403);
  if (writing >= WRITING) return reply(429);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = fromBase64(m.data);
  } catch {
    return reply(400);
  }
  if (bytes.length < 32 || bytes.length > MOST || String.fromCharCode(...bytes.subarray(0, 4)) !== 'MOG2') return reply(400);
  writing++;
  void fetch(`${server}/${m.url}`, { method: 'PUT', body: bytes, headers: { 'x-moga-frame': 'confirm' }, redirect: 'error' })
    .then(
      (r) => reply(r.status === 204 ? 204 : 507),
      () => reply(502),
    )
    .finally(() => writing--);
}

/** Answers the ask `m` that `source` sent, for the stage in `own`: nothing for a load it is not bound to, and nothing
 * once that load is replaced. */
export function keepFrameFor(
  own: { frameHost: FrameHost | null; loadSeq: number },
  m: { id?: unknown; url?: unknown; data?: unknown; seq?: unknown },
  source: { postMessage(data: string): void },
  server: string,
) {
  const host = own.frameHost;
  if (!fromHost(host, { source, server, seq: m.seq, loadSeq: own.loadSeq })) return;
  answerFrame(m, host.server, (r) => own.frameHost === host && own.loadSeq === host.seq && source.postMessage(JSON.stringify(r)));
}
