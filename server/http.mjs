// One HTTP surface for the stage (headless renders), the operation API and the Studio app.
//   GET  /api/stage?composition=x | ?asset=y   → { doc, tokens } for runtime/stage.html
//   GET  /api/ops                               → every operation with its JSON schema
//   POST /api/ops/<name>   body = input JSON     → { ok, result } | { ok: false, error }
//   GET  /*                                     → app/dist (Studio), /runtime, /core, fonts
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from '../ops/project.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.mp4': 'video/mp4',
};
const STATIC = ['/runtime/', '/core/', '/node_modules/@fontsource/'];

function sendFile(res, f) {
  if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return false;
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(res);
  return true;
}
const json = (res, code, v) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v));

export function createHandler(project, { registry, ctx } = {}) {
  const appDir = path.join(REPO, 'app/dist');
  return async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try {
      if (u.pathname === '/api/stage') {
        const target = u.searchParams.get('asset') ? { asset: u.searchParams.get('asset') } : { composition: u.searchParams.get('composition') };
        const doc = target.asset ? project.assetDoc(target.asset) : project.stageDoc(target.composition);
        return json(res, 200, { doc, tokens: project.tokens() });
      }
      if (u.pathname === '/api/events') {
        // live updates: an agent edits through the CLI or MCP, the Studio redraws
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write('retry: 1000\n\n');
        let timer;
        const w = fs.watch(project.dir, { recursive: true }, (_, f) => {
          if (!f || f.startsWith('out') || !f.endsWith('.json')) return;
          clearTimeout(timer);
          timer = setTimeout(() => res.write(`data: ${JSON.stringify({ file: f })}\n\n`), 60);
        });
        req.on('close', () => w.close());
        return;
      }
      if (registry && u.pathname === '/api/ops' && req.method === 'GET') return json(res, 200, registry.describe());
      if (registry && u.pathname.startsWith('/api/ops/') && req.method === 'POST') {
        let body = '';
        for await (const chunk of req) body += chunk;
        const name = u.pathname.slice('/api/ops/'.length);
        try {
          const result = await registry.run(name, body ? JSON.parse(body) : {}, { ...ctx, surface: 'http' });
          return json(res, 200, { ok: true, result });
        } catch (e) {
          return json(res, 400, { ok: false, error: e.message });
        }
      }
      if (u.pathname.startsWith('/files/') && ctx && ctx.outDir) {
        const f = path.join(ctx.outDir, path.normalize(u.pathname.slice(7)));
        if (f.startsWith(ctx.outDir) && sendFile(res, f)) return;
      }
      if (STATIC.some((p) => u.pathname.startsWith(p))) {
        const f = path.join(REPO, path.normalize(u.pathname));
        if (f.startsWith(REPO) && sendFile(res, f)) return;
      }
      const f = path.join(appDir, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname));
      if (f.startsWith(appDir) && sendFile(res, f)) return;
      if (sendFile(res, path.join(appDir, 'index.html'))) return; // SPA fallback
      res.writeHead(404).end('not found');
    } catch (e) {
      json(res, 500, { ok: false, error: e.message });
    }
  };
}

export function listen(handler, port = 0, host = '127.0.0.1') {
  const srv = http.createServer(handler);
  return new Promise((r) => srv.listen(port, host, () => r(srv)));
}
