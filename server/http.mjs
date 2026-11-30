// The full HTTP surface (DP6): the stage server, the operation API and the Studio app.
//   GET  /api/stage, /runtime, /core, fonts       → ops/stage-server.mjs
//   GET  /api/events                              → server-sent events when project files change
//   GET  /api/ops                                 → every operation with its JSON schema
//   POST /api/ops/<name>   body = input JSON      → { ok, result } | { ok: false, error }
//   GET  /files/*                                 → the project's out/ folder
//   GET  /*                                       → app/dist (Studio)
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from '../ops/project.mjs';
import { serveStage, sendFile, json, listen } from '../ops/stage-server.mjs';

export { listen };

export function createHandler(project, { registry, ctx } = {}) {
  const appDir = path.join(REPO, 'app/dist');
  return async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try {
      if (serveStage(project, req, res, u)) return;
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
      const f = path.join(appDir, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname));
      if (f.startsWith(appDir) && sendFile(res, f)) return;
      if (sendFile(res, path.join(appDir, 'index.html'))) return; // SPA fallback
      res.writeHead(404).end('not found');
    } catch (e) {
      json(res, 500, { ok: false, error: e.message });
    }
  };
}
