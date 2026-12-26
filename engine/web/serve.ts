// Serves the web build of the engine: this folder, the Wasm package (engine/pkg, also at /engine/pkg/ as the stage
// server serves it), the engine worker and its client (runtime/engine-*.ts and the core/ files they import, types
// stripped), the display lists
// in the folder --out names and the sources in engine/fixture/source.
//   node engine/web/serve.ts [--out engine/out] [--port 5190]
import fs from 'node:fs';
import http from 'node:http';
import { sourceFiles } from '../../ops/engine-preview.ts';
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
  '.mjs': 'text/javascript',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
};

/** `sources`: the folder of `?source=` files (engine/fixture/source); `media`: what /media/ serves (its media/). */
export function serve(port: number, out: string, at: { sources?: string; media?: string } = {}): Promise<http.Server> {
  const dirs: Record<string, string> = {
    '/pkg/': path.join(root, 'pkg'),
    '/engine/pkg/': path.join(root, 'pkg'),
    '/runtime/': path.join(root, '..', 'runtime'),
    // what the runtime imports from the project's model (core/sound-track.ts's loudness ceiling, its types)
    '/core/': path.join(root, '..', 'core'),
    '/node_modules/mediabunny/': path.join(root, '..', 'node_modules', 'mediabunny'),
    '/node_modules/es-module-lexer/': path.join(root, '..', 'node_modules', 'es-module-lexer'),
    // the sources' pictures and clips, as the stage serves a project's media/
    '/media/': at.media ?? path.join(at.sources ?? path.join(root, 'fixture', 'source'), 'media'),
    // the example projects' media, which the converted fixtures (engine/fixture/projects) reach by a path up to them
    '/examples/': path.join(root, '..', 'examples'),
    '/out/': path.resolve(out),
    '/source/': at.sources ?? path.join(root, 'fixture', 'source'),
    '/': import.meta.dirname,
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x').pathname;
    // a source and every file it imports (the library's components), as the engine's `load` takes them
    if (url.startsWith('/files/')) {
      const file = path.join(dirs['/source/']!, decodeURIComponent(url.slice('/files/'.length)));
      if (!fs.existsSync(file)) return void res.writeHead(404).end();
      return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(sourceFiles(file)));
    }
    const prefix = Object.keys(dirs).find((p) => url.startsWith(p))!;
    const dir = fs.realpathSync(dirs[prefix]!);
    const file = path.join(dir, url.slice(prefix.length) || 'index.html');
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    const type = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'accept-ranges': 'bytes' };
    // mediabunny reads a clip a byte range at a time
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (range) {
      const size = fs.statSync(file).size;
      const start = Number(range[1]),
        end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      res.writeHead(206, { ...type, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
    if (file.endsWith('.ts')) return void res.writeHead(200, type).end(stripTypeScriptTypes(fs.readFileSync(file, 'utf8')));
    res.writeHead(200, { ...type, 'content-length': fs.statSync(file).size });
    fs.createReadStream(file).pipe(res);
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
