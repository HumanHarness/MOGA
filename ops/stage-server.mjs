// Stage server (DP2): what a stage page needs and nothing else.
//   GET /api/stage?composition=x | ?asset=y  → { doc, tokens } for runtime/stage.html
//   GET /runtime/*, /core/*, bundled fonts    → static files
// The renderer starts one of these on its own; the full HTTP surface (server/http.mjs) mounts it.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './project.mjs';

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

export function sendFile(res, f) {
  if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return false;
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(res);
  return true;
}
export const json = (res, code, v) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v));

// Returns true when it answered the request.
export function serveStage(project, req, res, u) {
  if (u.pathname === '/api/stage') {
    const target = u.searchParams.get('asset') ? { asset: u.searchParams.get('asset') } : { composition: u.searchParams.get('composition') };
    const doc = target.asset ? project.assetDoc(target.asset) : project.stageDoc(target.composition);
    json(res, 200, { doc, tokens: project.tokens() });
    return true;
  }
  if (STATIC.some((p) => u.pathname.startsWith(p))) {
    const f = path.join(REPO, path.normalize(u.pathname));
    return f.startsWith(REPO) && sendFile(res, f);
  }
  return false;
}

export function createStageHandler(project) {
  return (req, res) => {
    const u = new URL(req.url, 'http://x');
    try {
      if (!serveStage(project, req, res, u)) res.writeHead(404).end('not found');
    } catch (e) {
      json(res, 500, { ok: false, error: e.message });
    }
  };
}

export function listen(handler, port = 0, host = '127.0.0.1') {
  const srv = http.createServer(handler);
  return new Promise((r) => srv.listen(port, host, () => r(srv)));
}
