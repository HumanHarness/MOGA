// MOGA's HTTP surface in the tab (DP9): the same handler `moga serve` runs (server/http.ts), fed requests that the
// service worker (sw.ts) forwards from the Studio and the stage. A request and a response are shaped like node:http's
// so the handler, sendFile and the AI SDK's stream piping run unchanged; /api/events is answered here, from the writes
// the in-memory file system reports, since there is no fs.watch.
import { EventEmitter } from 'events';
import { Buffer } from 'buffer';
import path from 'node:path';
import { createHandler } from '../../server/http.ts';
import { onClosed, projectById } from '../../ops/projects.ts';
import { footage, ready } from './media.ts';
import { bakedFile, serveBaked } from './serve-baked.ts';
import { dataUrl, inlineMedia, mediaPaths } from './inline.ts';
import { inlineCode } from './stage.ts';
import fs, { written } from './node/fs.ts';
import { storePreviewFrame } from './preview-frame.ts';
import { ensureProject, flush, unloadedProjects } from './store.ts';
import { HOME_OPS } from './home-ops.ts';
import type { Context } from '../../ops/context.ts';
import { stageDocAt } from '../../ops/review.ts';
import { sendFile } from '../../ops/stage-server.ts';
import { PROJECT_FILES } from './pages-host.ts';
import { downloadEvents, type Download } from '../../ops/download.ts';
import { isPresenceFile, participants, presenceEvents, readFiles, type Participant } from '../../ops/presence.ts';
import { presenceHost } from '../../ops/presence-agent.ts';
import { heard, liveBring } from '../../ops/live-sync.ts';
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
    // Reads can refresh the signed-in profile. Queue incidental Home writes in request order too.
    void flush(false);
    this.emit('finish');
    this.emit('close');
    return this;
  }
  flushHeaders() {
    this.flushHead();
  }
}

/**
 * MOGA's HTTP surface in the tab: the project it starts with, and every other one at /p/<id>/ (a project the person
 * made or opened), each with its own handler made the first time it is asked for, as `moga serve` does. A project
 * closed (deleted, or taken off the list with close) ends its live updates and is served no more.
 */
export function server(o: { registry: typeof Registry; projectDir: string; contextOf: (dir: string) => Context }) {
  const main = projectServer({ ctx: () => o.contextOf(o.projectDir), registry: o.registry, projectDir: o.projectDir });
  const open = new Map<string, ReturnType<typeof projectServer>>();
  onClosed.add((id, dir) => {
    if (path.resolve(dir) === path.resolve(o.projectDir)) main.close();
    open.get(id)?.close();
    open.delete(id);
  });
  return function handle(w: Wire, sink: Sink, closed: AbortSignal) {
    const m = /^\/p\/(p[0-9a-f]{10})(\/.*)?$/.exec(w.url.split('?')[0]);
    if (!m) return main(w, sink, closed);
    let h = open.get(m[1]);
    if (!h) {
      let dir: string;
      try {
        dir = projectById(m[1]).dir;
      } catch (e) {
        sink.head(404, { 'content-type': 'application/json' });
        sink.chunk(new TextEncoder().encode(JSON.stringify({ ok: false, error: (e as Error).message })));
        return sink.end();
      }
      h = projectServer({ ctx: () => o.contextOf(dir), registry: o.registry, projectDir: dir });
      open.set(m[1], h);
    }
    const q = w.url.includes('?') ? w.url.slice(w.url.indexOf('?')) : '';
    return h({ ...w, url: (m[2] || '/') + q }, sink, closed);
  };
}

function projectServer(o: { ctx: () => Context; registry: typeof Registry; projectDir: string }) {
  let handler: ReturnType<typeof createHandler> | null = null;
  const live = new Set<Res>();
  let jobs: unknown;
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
    if (isPresenceFile(f)) return readFiles(o.projectDir);
    if (f.startsWith('out') || !(f.endsWith('.json') || f.startsWith('components/'))) return;
    pending.add(f);
    clearTimeout(timer);
    timer = setTimeout(() => {
      for (const file of pending) live.forEach((r) => r.write(`data: ${JSON.stringify({ file })}\n\n`));
      pending.clear();
    }, 60);
  });

  // and how this project's downloads are going (hub_import), as the desktop server sends them
  presenceHost();
  presenceEvents.on('presence', (dir: string, presence: Participant[]) => {
    if (dir === path.resolve(o.projectDir)) live.forEach((r) => r.write(`data: ${JSON.stringify({ presence })}\n\n`));
  });
  downloadEvents.on('download', (download: Download) => {
    if (download.project === path.resolve(o.projectDir)) live.forEach((r) => r.write(`data: ${JSON.stringify({ download })}\n\n`));
  });

  // and live sync's: a chat whose reply another device is making, a media file on its way (no write seen here)
  heard.add((dir, file) => {
    if (dir === path.resolve(o.projectDir)) live.forEach((r) => r.write(`data: ${JSON.stringify({ file })}\n\n`));
  });

  // a request for the project's files (media, a stage, a page) reads the project from browser storage first; an
  // operation reads what it needs itself (moga.ts projectsFor), so the start screen's asks read no project
  function handle(w: Wire, sink: Sink, closed: AbortSignal) {
    const at = new URL(w.url, 'http://x').pathname;
    const op = /^\/api\/ops\/(\w+)$/.exec(at)?.[1];
    if (!unloadedProjects().includes(o.projectDir) || (op && HOME_OPS.has(op)) || at === '/api/events') return bringing(w, sink, closed);
    ensureProject(o.projectDir).then(
      () => bringing(w, sink, closed),
      (e: Error) => {
        sink.head(503, { 'content-type': 'application/json' });
        sink.chunk(new TextEncoder().encode(JSON.stringify({ ok: false, error: e.message })));
        sink.end();
      },
    );
  }
  // a media file live sync left in the cloud (this tab keeps another device's media there until it needs them) is
  // brought first, for a request that reads it: a video played or pictured, a file shown on its own
  function bringing(w: Wire, sink: Sink, closed: AbortSignal) {
    const u = new URL(w.url, 'http://x');
    const rel =
      u.pathname === '/footage'
        ? u.searchParams.get('src')
        : u.pathname === '/reference'
          ? u.searchParams.get('path')
          : /(?:^|\/)(media\/.+)$/.exec(decodeURIComponent(u.pathname))?.[1];
    if (!rel) return serve(w, sink, closed);
    void liveBring(o.projectDir, rel.replace(/^\//, '')).finally(() => serve(w, sink, closed));
  }
  function serve(w: Wire, sink: Sink, closed: AbortSignal) {
    const req = new Req(w.method, w.url, w.headers, w.body);
    const res = new Res(sink);
    closed.addEventListener('abort', () => {
      res.destroyed = true;
      req.emit('close');
      res.emit('close');
      live.delete(res);
    });
    const u = new URL(w.url, 'http://x');
    if (u.pathname.startsWith(PROJECT_FILES)) {
      // a file of the project, and only of it: what an <Html> page an export draws reads (pages-host.ts), as CEF reads
      // it from the project's folder on the desktop
      const root = path.resolve(o.projectDir);
      const f = path.resolve(root, decodeURIComponent(u.pathname.slice(PROJECT_FILES.length)));
      if (!f.startsWith(root + path.sep) || !sendFile(res as never, f, w.headers.range)) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('not a file of the project');
      }
      return;
    }
    if (u.pathname === '/api/stage' && u.searchParams.get('inline')) {
      // for the Studio's preview, whose frame cannot ask for media itself (studio/features/preview.tsx)
      const p = o.ctx().project;
      const lang = u.searchParams.get('lang') || undefined;
      const asset = u.searchParams.get('asset');
      try {
        const composition = u.searchParams.get('composition') || '';
        // an older version (a commit), for a change before and after (studio/features/compare.tsx)
        const version = u.searchParams.get('version');
        // one element of a change before, the rest after (studio/features/compare.tsx)
        const unit = u.searchParams.get('unit'),
          on = u.searchParams.get('on');
        const only = unit && on ? { only: { unit, on } } : {};
        const doc = version
          ? stageDocAt(p, version, { ...(asset ? { asset } : { composition }), lang, ...only })
          : asset
            ? p.assetDoc(asset, lang)
            : p.stageDoc(composition, lang);
        // what live sync left in the cloud comes first (sent inline, the frame cannot ask for it later)
        void Promise.all(mediaPaths(doc).map((rel) => liveBring(o.projectDir, rel))).finally(() => {
          res.writeHead(200, { 'content-type': 'application/json' });
          // refs: the media named, each with its stamp, for the app to hand the frame as files (blob: URLs there, read
          // from storage as they play); 1: the media inlined as data: URLs (whole files in the message, kept for the compare)
          if (u.searchParams.get('inline') === 'refs') {
            let inlined = false;
            const shown = inlineCode(doc, o.projectDir, () => (inlined = true));
            const media = Object.fromEntries(
              mediaPaths(shown).flatMap((rel) => {
                const st = fs.statSync(path.join(o.projectDir, rel), { throwIfNoEntry: false });
                return st?.isFile() ? [[rel, `${st.size}-${Math.round(st.mtimeMs)}`]] : [];
              }),
            );
            res.end(
              JSON.stringify({ doc: shown, tokens: version || asset ? p.tokens() : p.tokensFor(composition), media, ...(inlined ? { bakeDoc: doc } : {}) }),
            );
          } else res.end(JSON.stringify({ doc: inlineMedia(doc, o.projectDir), tokens: p.tokens() }));
        });
      } catch (e) {
        // an answer, not a hang: the preview says it cannot open
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: (e as Error).message }));
      }
      return;
    }
    if (u.pathname === '/api/media-stamp') {
      // a file's stamp (size and time), so the app hands the stage's frame its bytes only when they changed
      const f = path.resolve(o.projectDir, u.searchParams.get('path') || '');
      const st = f.startsWith(o.projectDir + path.sep) ? fs.statSync(f, { throwIfNoEntry: false }) : undefined;
      res.writeHead(st?.isFile() ? 200 : 404, { 'content-type': 'application/json' });
      res.end(JSON.stringify(st?.isFile() ? { stamp: `${st.size}-${Math.round(st.mtimeMs)}` } : { error: 'no such file' }));
      return;
    }
    if (u.pathname === '/reference' && u.searchParams.get('inline')) {
      // a video from the library shown on its own: the stage's frame gets its bytes from the app (preview.tsx)
      const f = path.resolve(o.projectDir, u.searchParams.get('path') || '');
      const ok = f.startsWith(o.projectDir + path.sep) && fs.existsSync(f);
      res.writeHead(ok ? 200 : 404, { 'content-type': 'application/json' });
      res.end(JSON.stringify(ok ? { src: dataUrl(f) } : { error: 'no such video' }));
      return;
    }
    if (u.pathname === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.write('retry: 1000\n\n');
      res.write(`data: ${JSON.stringify({ presence: participants(o.projectDir) })}\n\n`);
      live.add(res);
      // how far a transcription has got: a tab's jobs tell it on the same stream as a server's (server/http.ts)
      jobs ??= o.ctx().renderer.on('job', (job: unknown) => live.forEach((r) => r.write(`data: ${JSON.stringify({ job })}\n\n`)));
      return;
    }
    // a frame the engine preview baked (ops/engine-baked.ts), read from storage; its PUT and the stamp its key takes
    // are the handler's (server/http.ts)
    if (w.method === 'PUT' && w.headers['x-moga-frame'] === 'confirm') {
      const match = /^\/baked\/(engine|pages)\/([0-9a-f]{32}\.rgba\.z)$/.exec(w.url);
      if (!match || !w.body) {
        res.writeHead(400, {});
        res.end();
        return;
      }
      const data = new Uint8Array(w.body);
      void ready(o.projectDir)
        .then(() => storePreviewFrame(o.projectDir, match[1] as 'engine' | 'pages', match[2]!, data, closed))
        .catch(() => false)
        .then((ok) => {
          if (!closed.aborted) {
            res.writeHead(ok ? 204 : 507, { 'cache-control': 'no-store' });
            res.end();
          }
        });
      return;
    }
    const baked = bakedFile(u, w.method, o.projectDir);
    if (baked) return serveBaked(baked, res, w.method === 'HEAD');
    if (u.pathname === '/footage') {
      // a video layer's still for one frame, decoded here (media.ts)
      const src = (u.searchParams.get('src') ?? '').replace(/^\//, '');
      const f = path.resolve(o.projectDir, src);
      footage(f, Number(u.searchParams.get('fps')) || 30, Number(u.searchParams.get('n')) || 0).then(
        (jpg) => {
          res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'max-age=31536000' });
          res.end(Buffer.from(jpg));
        },
        (e: Error) => {
          res.writeHead(404, { 'content-type': 'text/plain' });
          res.end(e.message);
        },
      );
      return;
    }
    handler ??= createHandler(o.ctx().project, { registry: o.registry, ctx: o.ctx(), inTab: true });
    // what ffprobe reads on the desktop is read ahead here, so the operations find it
    void ready(o.projectDir).then(() => handler!(req as never, res as never));
  }
  /** The project closed: its live updates end (a Studio still on it asks again). */
  handle.close = () => {
    for (const r of live) r.end();
    live.clear();
  };
  return handle;
}
