// Serves the prototype page, its wasm, the fonts (--fonts, default /tmp/moga-fonts) and, under /abs/, the pictures the
// display lists name by absolute path, only inside the project folder given (--project). Binds to localhost only.
//   node serve.ts [port] --project <dir> [--fonts dir]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname);
const port = Number(process.argv[2]) || 8787;
const fi = process.argv.indexOf('--fonts');
const fonts = fi > 0 ? process.argv[fi + 1]! : '/tmp/moga-fonts';
const pi = process.argv.indexOf('--project');
const project = pi > 0 ? fs.realpathSync(process.argv[pi + 1]!) : null;
const inProject = (f: string) => !!project && path.resolve(f).startsWith(project + path.sep);
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
http
  .createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
    if (u.startsWith('/abs/') && !inProject(u.slice(4))) return res.writeHead(403).end('outside the project');
    const file = u.startsWith('/abs/') ? u.slice(4) : u.startsWith('/fonts/') ? path.join(fonts, u.slice(7)) : path.join(here, u === '/' ? 'index.html' : u);
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end('not found');
      res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(data);
    });
  })
  .listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/`));
