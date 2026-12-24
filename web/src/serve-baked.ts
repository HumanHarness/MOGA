// The engine preview's baked frames and `<Html>` pages' kept frames in the tab (ops/engine-baked.ts writes them to
// out/baked/engine/ and out/baked/pages/, in OPFS): each
// read back whole, from storage, where its bytes stay (store.ts keeps them cold), as the desktop serves the file.
import path from 'node:path';
import { Buffer } from 'buffer';
import fs from './node/fs.ts';
import { readRange } from './node/handles.ts';
import { bakedFramePath, type BakedKind } from '../../ops/engine-baked.ts';

type Res = { writeHead(code: number, headers: Record<string, string>): unknown; end(b?: string | Uint8Array): unknown };

/** The baked frame a request reads (GET /baked/engine/<key>.rgba.z, or a page's /baked/pages/<name>.rgba.z), or null. */
export function bakedFile(u: URL, method: string, dir: string): string | null {
  const m = (method === 'GET' || method === 'HEAD') && /^\/baked\/(engine|pages)\/([^/]+)$/.exec(u.pathname);
  if (!m) return null;
  const f = bakedFramePath(dir, decodeURIComponent(m[2]!), m[1] as BakedKind);
  return f && path.resolve(f);
}

export function serveBaked(f: string, res: Res, head = false) {
  const size = fs.statSync(f, { throwIfNoEntry: false })?.size;
  if (!size) {
    res.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
    return res.end(head ? undefined : 'not baked');
  }
  const headers = { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'content-length': String(size) };
  if (head) {
    res.writeHead(200, headers);
    return res.end();
  }
  void readRange(fs, f, 0, size - 1).then(
    (b) => {
      if (b.byteLength !== size) {
        res.writeHead(500, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
        return res.end('Short baked frame');
      }
      res.writeHead(200, headers);
      res.end(Buffer.from(b));
    },
    (e: Error) => {
      // another tab let the frame go to make room (site-frames.ts): not kept any more, so baked again
      if (e.name === 'NotFoundError') {
        res.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
        return res.end('not baked');
      }
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end(e.message);
    },
  );
}
