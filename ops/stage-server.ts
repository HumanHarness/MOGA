// Stage server (DP2): what a stage page needs and nothing else.
//   GET /api/stage?composition=x | ?asset=y  → { doc, tokens } for runtime/stage.html (&version=<commit>: as it was then)
//   GET /api/engine-source?composition=x     → { entry, files } | { skipped } for runtime/engine-stage.html
//   GET /runtime/*, /core/*, bundled fonts    → static files
//   GET /media/*, /sites/*, /baked/*          → the project's media/, kept sites' pictures, baked seconds (out/baked/)
//   GET /footage?src=media/x.mp4&fps=30&n=12  → frame n of a video layer's clip, as a still
//   GET /footage?src=…&fps=30&index           → how to decode the clip in the page and which frame each still is
//   GET /footage?src=…&bytes                  → the clip itself (byte ranges)
//   GET /footage?src=…&fps=30&index&proxy     → the same for playing, from the clip's proxy when it has one; &bytes&proxy: its bytes
// The renderer starts one of these on its own; the full HTTP surface (server/http.ts) mounts it.
import http from 'node:http';
import fs from 'node:fs';
import { footageFrameAsync, footageIndexAsync, referenceFile } from './references.ts';
import { conformSound } from './sound-conform.ts';
import { playIndexAsync, readyProxy } from './proxy.ts';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import type { IncomingMessage, ServerResponse, RequestListener, Server } from 'node:http';
import { REPO, type Project } from './project.ts';
import { readFrame } from './preview-rgba.ts';
import { enginePreview } from './engine-preview.ts';
import { stageFrameBytes } from './memory.ts';
import { stageDocAt } from './review.ts';

type Res = ServerResponse;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.ts': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
};
// the engine's Wasm build (engine/pkg) and the packs' faces, for the preview through the engine
const STATIC = ['/runtime/', '/core/', '/node_modules/@fontsource/', '/node_modules/three/', '/engine/pkg/', '/engine/library/'];

// The stage page loads core/ and runtime/ TypeScript as ES modules; types are stripped on the way out
// (no build step). Cached by mtime.
const stripped = new Map<string, { mtime: number; js: string }>();
// stripTypeScriptTypes is stable in use but still flagged experimental; keep that one warning out of the CLI output
function quietly<T>(f: () => T): T {
  const emit = process.emitWarning;
  process.emitWarning = (() => {}) as typeof process.emitWarning;
  try {
    return f();
  } finally {
    process.emitWarning = emit;
  }
}
function sendTs(res: Res, f: string) {
  const mtime = fs.statSync(f).mtimeMs;
  let hit = stripped.get(f);
  if (!hit || hit.mtime !== mtime) {
    hit = { mtime, js: quietly(() => stripTypeScriptTypes(fs.readFileSync(f, 'utf8'))) };
    stripped.set(f, hit);
  }
  res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }).end(hit.js);
}

export function sendFile(res: Res, f: string, range?: string, cors = false): boolean {
  if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return false;
  if (f.endsWith('.ts')) {
    sendTs(res, f);
    return true;
  }
  const type = MIME[path.extname(f).toLowerCase()] || 'application/octet-stream';
  // a code layer's page has no origin of its own (a sandboxed frame): its module scripts load media/ across origins
  const open = cors ? { 'access-control-allow-origin': '*' } : {};
  // videos seek by byte ranges
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
  if (m) {
    const size = fs.statSync(f).size;
    const start = m[1] ? +m[1] : Math.max(0, size - +m[2]);
    const end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
    if (start >= size || end < start) {
      res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
      return true;
    }
    res.writeHead(206, {
      ...open,
      'content-type': type,
      'content-range': `bytes ${start}-${end}/${size}`,
      'accept-ranges': 'bytes',
      'content-length': end - start + 1,
    });
    fs.createReadStream(f, { start, end }).pipe(res);
    return true;
  }
  res.writeHead(200, { ...open, 'content-type': type, 'cache-control': 'no-store', 'accept-ranges': 'bytes', 'content-length': fs.statSync(f).size });
  fs.createReadStream(f).pipe(res);
  return true;
}
export const json = (res: Res, code: number, v: unknown) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v));

// Returns true when it answered the request.
export function serveStage(project: Project, req: IncomingMessage, res: Res, u: URL): boolean {
  if (u.pathname === '/api/stage') {
    const asset = u.searchParams.get('asset');
    const lang = u.searchParams.get('lang') || undefined;
    const composition = u.searchParams.get('composition') || '';
    // an older version (a commit), to show a change before and after
    const version = u.searchParams.get('version');
    // one element of a change before, the rest after (studio/features/compare.tsx)
    const unit = u.searchParams.get('unit'),
      on = u.searchParams.get('on');
    const only = unit && on ? { only: { unit, on } } : {};
    let doc;
    try {
      doc = version
        ? stageDocAt(project, version, { ...(asset ? { asset } : { composition }), lang, ...only })
        : asset
          ? project.assetDoc(asset, lang)
          : project.stageDoc(composition, lang);
    } catch (e) {
      // not in that version (or not at all): an answer the compare can tell apart from a failure
      json(res, 404, { error: (e as Error).message });
      return true;
    }
    json(res, 200, { doc, tokens: version || asset ? project.tokens() : project.tokensFor(composition) });
    return true;
  }
  // the composition as the engine's source, for the preview through the engine (runtime/engine-stage.html)
  if (u.pathname === '/api/engine-source') {
    const composition = u.searchParams.get('composition') || '';
    try {
      const compiled = project.compiled({ composition });
      // the packs' faces, beside the stage's own (which the page reads from stage.html)
      const library = path.join(REPO, 'engine', 'library');
      const sheets = fs.existsSync(library)
        ? fs
            .readdirSync(library)
            .sort()
            .filter((d) => fs.existsSync(path.join(library, d, 'fonts.css')))
            .map((d) => `/engine/library/${d}/fonts.css`)
        : [];
      json(res, 200, { ...enginePreview(project.dir, composition, compiled, u.searchParams.get('theme') || undefined), sheets });
    } catch (e) {
      json(res, 404, { error: (e as Error).message });
    }
    return true;
  }
  // a reference video, inside the project or linked from elsewhere on disk (only the ones the project names)
  if (u.pathname === '/reference') {
    const ref = u.searchParams.get('path') || '';
    const known = path.isAbsolute(ref) ? (project.config.references ?? []).map((r) => path.resolve(project.dir, r)).includes(ref) : true;
    if (!known) return (res.writeHead(403).end('not a linked reference'), true);
    return sendFile(res, referenceFile(project.dir, ref), req.headers.range);
  }
  // one frame of the clip a video layer shows (a still, made with the stretch around it; see footageFrameAsync)
  if (u.pathname === '/footage') {
    // a linked video by its absolute path (the original, never copied); anything else is in the project
    const raw = u.searchParams.get('src') || '';
    const linked = (project.config.references ?? []).map((r) => path.resolve(project.dir, r));
    const src = path.isAbsolute(raw) && linked.includes(path.resolve(raw)) ? raw : raw.replace(/^\//, '');
    // an absolute path that is neither linked nor, slash taken off, a file in the project is not served
    if (path.isAbsolute(src) || (path.isAbsolute(raw) && src !== raw && !fs.existsSync(path.join(project.dir, src))))
      if (!linked.includes(path.resolve(src))) return (res.writeHead(403).end('not a linked video'), true);
    const fps = Number(u.searchParams.get('fps')) || 30;
    // while it plays, the stage decodes the clip itself: its bytes, by ranges, and where each frame is in them; &proxy:
    // its proxy's, when it has one (ops/proxy.ts), which only the stage's decoder ever reads
    const proxy = u.searchParams.has('proxy');
    if (u.searchParams.has('bytes'))
      return (
        sendFile(res, proxy ? (readyProxy(project.dir, src) ?? '') : referenceFile(project.dir, src), req.headers.range) ||
        (res.writeHead(404).end('no proxy'), true)
      );
    // decoding a clip into stills takes seconds: answered when it is done, while the server goes on answering others
    const fail = (e: Error) => json(res, 500, { ok: false, error: e.message });
    if (u.searchParams.has('index')) {
      (proxy ? playIndexAsync : footageIndexAsync)(project.dir, src, fps).then((ix) => json(res, 200, ix), fail);
      return true;
    }
    footageFrameAsync(project.dir, src, fps, Number(u.searchParams.get('n')) || 0).then((f) => sendFile(res, f) || res.writeHead(404).end('not found'), fail);
    return true;
  }
  // a sound's samples, decoded once on disk and read by range as it plays (ops/sound-conform.ts); &meta: how many
  if (u.pathname === '/sound') {
    const root = path.resolve(project.dir);
    const f = path.resolve(root, (u.searchParams.get('src') || '').replace(/^\//, ''));
    if (!f.startsWith(root + path.sep) || !fs.existsSync(f)) return (res.writeHead(404).end('not found'), true);
    conformSound(project.dir, f).then(
      (c) => (u.searchParams.has('meta') ? json(res, 200, { frames: c.frames, rate: c.rate, channels: c.channels }) : sendFile(res, c.file, req.headers.range)),
      (e: Error) => json(res, 500, { ok: false, error: e.message }),
    );
    return true;
  }
  // what the stage may hold of decoded preview frames, from MOGA's one memory budget (ops/memory.ts)
  if (u.pathname === '/memory') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
    return (res.end(JSON.stringify({ frames: stageFrameBytes() })), true);
  }
  // Only immutable, checksummed preview frames. Decompression stays bounded by the capture budget.
  const raw = /^\/baked\/rgba\/([0-9a-f]{64})$/.exec(u.pathname);
  if (raw) {
    const size = Number(u.searchParams.get('bytes'));
    if (!Number.isSafeInteger(size) || size < 4 || size > 32 * 2 ** 20) return (res.writeHead(400).end(), true);
    void readFrame(path.join(project.dir, 'out', 'baked', 'frames', raw[1] + '.rgba.z'), size, true).then((bytes) => {
      if (!bytes) return res.writeHead(404).end();
      res
        .writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-length': bytes.length,
          'cache-control': 'no-store',
          'access-control-allow-origin': '*',
        })
        .end(bytes);
    });
    return true;
  }
  const folder = ['media', 'sites', 'baked'].find((d) => u.pathname.startsWith(`/${d}/`));
  if (folder) {
    // baked seconds are this computer's cache (out/baked, ops/registry/bake.ts), not the project's files
    const root = folder === 'baked' ? path.join(project.dir, 'out', 'baked') : path.join(project.dir, folder);
    const f = path.join(root, path.normalize(decodeURIComponent(u.pathname.slice(folder.length + 2))));
    return f.startsWith(root + path.sep) && sendFile(res, f, req.headers.range, true);
  }
  if (STATIC.some((p) => u.pathname.startsWith(p))) {
    const f = path.join(REPO, path.normalize(u.pathname));
    // three.js is imported by code layers, whose sandboxed pages load it across origins
    return f.startsWith(REPO) && sendFile(res, fromModules(f) || f, undefined, u.pathname.startsWith('/node_modules/three/'));
  }
  return false;
}

// Installed from npm, MOGA's own dependencies (the fonts) sit in a node_modules above it, not in REPO/node_modules: a
// file there is looked for the way Node finds a package, in each folder up from REPO.
function fromModules(f: string): string | undefined {
  const inModules = path.join(REPO, 'node_modules') + path.sep;
  if (!f.startsWith(inModules) || fs.existsSync(f)) return;
  const rel = f.slice(REPO.length + 1);
  for (let dir = path.dirname(REPO); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, rel))) return path.join(dir, rel);
    if (path.dirname(dir) === dir) return;
  }
}

export function createStageHandler(project: Project): RequestListener {
  return (req, res) => {
    const u = new URL(req.url || '/', 'http://x');
    try {
      if (!serveStage(project, req, res, u)) res.writeHead(404).end('not found');
    } catch (e) {
      json(res, 500, { ok: false, error: (e as Error).message });
    }
  };
}

export function listen(handler: RequestListener, port = 0, host = '127.0.0.1'): Promise<Server> {
  const srv = http.createServer(handler);
  return new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(port, host, () => {
      srv.off('error', reject);
      resolve(srv);
    });
  });
}
