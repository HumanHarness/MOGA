// MOGA's HTTP surface in the tab (DP9): the same handler `moga serve` runs (server/http.ts), fed requests that the
// service worker (sw.ts) forwards from the Studio and the stage. A request and a response are shaped like node:http's
// so the handler, sendFile and the AI SDK's stream piping run unchanged; /api/events is answered here, from the writes
// the in-memory file system reports, since there is no fs.watch.
import { EventEmitter } from 'events';
import { Buffer } from 'buffer';
import path from 'node:path';
import { createHandler } from '../../server/http.ts';
import fs, { written } from './node/fs.ts';
import type { Context } from '../../ops/context.ts';
import type { registry as Registry } from '../../ops/registry.ts';

export type Wire = { method: string; url: string; headers: Record<string, string>; body?: ArrayBuffer };
/** What goes back to the service worker: the head, then the body in chunks. */
export type Sink = { head(status: number, headers: Record<string, string>): void; chunk(b: Uint8Array): void; end(): void };

class Req extends EventEmitter {
  constructor(
    readonly method: string,
    readonly url: string,
    readonly headers: Record<string, string>,
    private body?: ArrayBuffer,
  ) {
    super();
  }
  async *[Symbol.asyncIterator]() {
    // node:http yields Buffers, which the handler joins as text
    if (this.body && this.body.byteLength) yield Buffer.from(this.body);
  }
}

const bytes = (c: unknown): Uint8Array =>
  typeof c === 'string' ? new TextEncoder().encode(c) : c instanceof Uint8Array ? c : new Uint8Array(c as ArrayBuffer);

class Res extends EventEmitter {
  statusCode = 200;
  headersSent = false;
  writableFinished = false;
  writableEnded = false;
  destroyed = false;
  writable = true;
  private headers: Record<string, string> = {};
  constructor(private sink: Sink) {
    super();
  }
  setHeader(k: string, v: string | number) {
    this.headers[k.toLowerCase()] = String(v);
    return this;
  }
  getHeader(k: string) {
    return this.headers[k.toLowerCase()];
  }
  writeHead(code: number, a?: unknown, b?: unknown) {
    const h = (typeof a === 'string' ? b : a) as Record<string, string | number> | undefined;
    this.statusCode = code;
    for (const [k, v] of Object.entries(h ?? {})) this.setHeader(k, v);
    this.flushHead();
    return this;
  }
  private flushHead() {
    if (this.headersSent) return;
    this.headersSent = true;
    this.sink.head(this.statusCode, this.headers);
  }
  write(c: unknown) {
    this.flushHead();
    if (c != null) this.sink.chunk(bytes(c));
    return true;
  }
  end(c?: unknown) {
    if (this.writableEnded) return this;
    if (typeof c === 'function') c = undefined;
    if (c != null) this.write(c);
    this.flushHead();
    this.writableEnded = this.writableFinished = true;
    this.sink.end();
    this.emit('finish');
    this.emit('close');
    return this;
  }
  flushHeaders() {
    this.flushHead();
  }
}

export function server(o: { ctx: () => Context; registry: typeof Registry; projectDir: string }) {
  let handler: ReturnType<typeof createHandler> | null = null;
  const live = new Set<Res>();
  // live updates, as the desktop server's fs.watch sends them: a project JSON file changed, or an agent pointed the
  // Studio at something (out/show.json)
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pending = new Set<string>();
  written.add((p) => {
    if (!p.startsWith(o.projectDir + '/')) return;
    const f = path.relative(o.projectDir, p);
    if (f === path.join('out', 'show.json')) {
      try {
        const show = JSON.parse(fs.readFileSync(p, 'utf8') as string);
        live.forEach((r) => r.write(`data: ${JSON.stringify({ show })}\n\n`));
      } catch {
        /* half written */
      }
      return;
    }
    if (f.startsWith('out') || !f.endsWith('.json')) return;
    pending.add(f);
    clearTimeout(timer);
    timer = setTimeout(() => {
      for (const file of pending) live.forEach((r) => r.write(`data: ${JSON.stringify({ file })}\n\n`));
      pending.clear();
    }, 60);
  });

  return function handle(w: Wire, sink: Sink, closed: AbortSignal) {
    const req = new Req(w.method, w.url, w.headers, w.body);
    const res = new Res(sink);
    closed.addEventListener('abort', () => {
      res.destroyed = true;
      req.emit('close');
      res.emit('close');
      live.delete(res);
    });
    const u = new URL(w.url, 'http://x');
    if (u.pathname === '/api/stage' && u.searchParams.get('inline')) {
      // for the Studio's preview, whose frame cannot ask for media itself (studio/features/preview.tsx)
      const p = o.ctx().project;
      const lang = u.searchParams.get('lang') || undefined;
      const asset = u.searchParams.get('asset');
      const doc = asset ? p.assetDoc(asset, lang) : p.stageDoc(u.searchParams.get('composition') || '', lang);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ doc: inlineMedia(doc, o.projectDir), tokens: p.tokens() }));
      return;
    }
    if (u.pathname === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.write('retry: 1000\n\n');
      live.add(res);
      return;
    }
    handler ??= createHandler(o.ctx().project, { registry: o.registry, ctx: o.ctx() });
    void handler(req as never, res as never);
  };
}

const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};
/** Every media/… path in a document as a data: URL of the file's bytes. */
function inlineMedia<T>(v: T, dir: string): T {
  const seen = new Map<string, string>();
  const walk = (x: unknown): unknown => {
    if (typeof x === 'string') {
      const m = /^\.?\/?(media\/.+)$/.exec(x);
      if (!m) return x;
      if (seen.has(m[1])) return seen.get(m[1]);
      const f = path.join(dir, m[1]);
      if (!fs.existsSync(f)) return x;
      const url = `data:${TYPES[f.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'};base64,${Buffer.from(fs.readFileSync(f) as Uint8Array).toString('base64')}`;
      seen.set(m[1], url);
      return url;
    }
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)]));
    return x;
  };
  return walk(v) as T;
}
