// Serves the prototype page, its wasm, the fonts (--fonts, default /tmp/moga-fonts) and, under /abs/, the pictures the
// display lists name by absolute path, only inside the project folder given (--project). /footage and /api/stage are the stage
// server's (clips decoded in the page: their index and bytes), /runtime/*.ts MOGA's runtime modules with their types
// stripped (runtime/footage.ts), /project.json the project's folder. Binds to localhost only.
//   node serve.ts [port] --project <dir> [--fonts dir]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { Project } from '../../../../../ops/project.ts';
import { createStageHandler } from '../../../../../ops/stage-server.ts';
const here = path.dirname(new URL(import.meta.url).pathname);
const port = Number(process.argv[2]) || 8787;
const fi = process.argv.indexOf('--fonts');
const fonts = fi > 0 ? process.argv[fi + 1]! : '/tmp/moga-fonts';
const pi = process.argv.indexOf('--project');
const project = pi > 0 ? fs.realpathSync(process.argv[pi + 1]!) : null;
const inProject = (f: string) => !!project && path.resolve(f).startsWith(project + path.sep);
const stage = project ? createStageHandler(new Project(project)) : null;
const runtime = path.resolve(here, '../../../../../runtime');
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
http
  .createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
    if ((u === '/footage' || u === '/api/stage') && stage) return stage(req, res);
    if (u === '/project.json') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ dir: project }));
    if (u.startsWith('/runtime/') && u.endsWith('.ts')) {
      const f = path.join(runtime, path.basename(u));
      if (!fs.existsSync(f)) return res.writeHead(404).end('not found');
      return res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }).end(stripTypeScriptTypes(fs.readFileSync(f, 'utf8')));
    }
    if (u.startsWith('/abs/') && !inProject(u.slice(4))) return res.writeHead(403).end('outside the project');
    const file = u.startsWith('/abs/') ? u.slice(4) : u.startsWith('/fonts/') ? path.join(fonts, u.slice(7)) : path.join(here, u === '/' ? 'index.html' : u);
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end('not found');
      res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(data);
    });
  })
  .listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/`));
