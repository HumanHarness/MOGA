// Serves the web build of the engine: this folder, the Wasm package (engine/pkg, also at /engine/pkg/ as the stage
// server serves it), the engine worker and its client (runtime/engine-*.ts, types stripped), the frames
// engine/frames.ts wrote and the sources in engine/fixture/source.
//   node engine/web/serve.ts [--out engine/out] [--port 5190]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { stripTypeScriptTypes } from 'node:module';

const root = path.join(import.meta.dirname, '..');
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.tsx': 'text/plain; charset=utf-8',
  '.ts': 'text/javascript',
};

export function serve(port: number, out: string): Promise<http.Server> {
  const dirs: Record<string, string> = {
    '/pkg/': path.join(root, 'pkg'),
    '/engine/pkg/': path.join(root, 'pkg'),
    '/runtime/': path.join(root, '..', 'runtime'),
    '/out/': path.resolve(out),
    '/source/': path.join(root, 'fixture', 'source'),
    '/': import.meta.dirname,
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x').pathname;
    const prefix = Object.keys(dirs).find((p) => url.startsWith(p))!;
    const file = path.join(dirs[prefix]!, url.slice(prefix.length) || 'index.html');
    if (!file.startsWith(dirs[prefix]!) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    });
    if (file.endsWith('.ts')) res.end(stripTypeScriptTypes(fs.readFileSync(file, 'utf8')));
    else fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(port, () => ok(server)));
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      out: { type: 'string', default: 'engine/out' },
      port: { type: 'string', default: '5190' },
    },
  });
  await serve(Number(values.port), values.out!);
  console.log(`http://localhost:${values.port}/`);
}
