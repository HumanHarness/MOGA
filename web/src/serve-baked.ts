// The engine preview's baked frames in the tab (ops/engine-baked.ts writes them to out/baked/engine/, in OPFS): each
// read back whole, from storage, where its bytes stay (store.ts keeps them cold), as the desktop serves the file.
import path from 'node:path';
import { Buffer } from 'buffer';
import fs from './node/fs.ts';
import { readRange } from './node/handles.ts';
import { bakedFramePath } from '../../ops/engine-baked.ts';

type Res = { writeHead(code: number, headers: Record<string, string>): unknown; end(b?: string | Uint8Array): unknown };

/** The baked frame a request reads (GET /baked/engine/<key>.rgba.z), or null. */
export function bakedFile(u: URL, method: string, dir: string): string | null {
  if (method !== 'GET' || !u.pathname.startsWith('/baked/engine/')) return null;
  const f = bakedFramePath(dir, decodeURIComponent(u.pathname.slice('/baked/engine/'.length)));
  return f && path.resolve(f);
}

export function serveBaked(f: string, res: Res) {
  const size = fs.statSync(f, { throwIfNoEntry: false })?.size;
  if (!size) {
    res.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
    return res.end('not baked');
  }
  void readRange(fs, f, 0, size - 1).then(
    (b) => {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(Buffer.from(b));
    },
    (e: Error) => {
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end(e.message);
    },
  );
}
