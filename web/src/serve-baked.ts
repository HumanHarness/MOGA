// The preview's baked seconds in the tab (ops/registry/bake.ts writes them to out/baked/), served as the desktop's stage
// server serves them (ops/stage-server.ts /baked/* and /footage …&index, …&bytes): the index of the seconds there are,
// and each second's sample index and byte ranges, which the preview's decoder reads (runtime/footage.ts).
import path from 'node:path';
import { Buffer } from 'buffer';
import fs from './node/fs.ts';
import { clipIndex } from './clip-index.ts';
import { readRange } from './node/handles.ts';

type Res = { writeHead(code: number, headers: Record<string, string>): unknown; end(b?: string | Uint8Array): unknown };

/** The baked file a request names (/baked/<file>, or /footage?src=out/baked/<file> for its index or bytes), or null. */
export function bakedFile(u: URL, dir: string): string | null {
  const root = path.join(dir, 'out', 'baked');
  const rel = u.pathname.startsWith('/baked/')
    ? decodeURIComponent(u.pathname.slice('/baked/'.length))
    : u.pathname === '/footage' && (u.searchParams.has('index') || u.searchParams.has('bytes'))
      ? /^\/?out\/baked\/(.+)$/.exec(u.searchParams.get('src') ?? '')?.[1]
      : undefined;
  if (!rel) return null;
  const f = path.resolve(root, rel);
  return f.startsWith(root + path.sep) ? f : null;
}

export function serveBaked(f: string, u: URL, range: string | undefined, res: Res) {
  if (!fs.existsSync(f)) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    return res.end('not baked');
  }
  if (u.searchParams.has('index')) {
    void clipIndex(f, Number(u.searchParams.get('fps')) || 30).then(
      (ix) => {
        res.writeHead(ix ? 200 : 404, { 'content-type': 'application/json' });
        res.end(JSON.stringify(ix));
      },
      (e: Error) => {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end(e.message);
      },
    );
    return;
  }
  // a second's bytes stay in browser storage (store.ts keepCold): only the range asked for is read
  const size = fs.statSync(f).size;
  const type = f.endsWith('.json') ? 'application/json' : 'video/mp4';
  const r = /^bytes=(\d+)-(\d*)$/.exec(range ?? '');
  const lo = r ? Number(r[1]) : 0;
  const hi = Math.min(size - 1, r?.[2] ? Number(r[2]) : size - 1);
  void readRange(fs, f, lo, hi).then(
    (b) => {
      if (r) res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${lo}-${hi}/${size}` });
      else res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      res.end(Buffer.from(b));
    },
    (e: Error) => {
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end(e.message);
    },
  );
}
