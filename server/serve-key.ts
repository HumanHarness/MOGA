// The key of a MOGA home's serve (docs/decisions/shared-serve.md#door). A loopback port answers whoever asks on this
// computer, another user of it too, so every address the serve gives out has the key in front of its path,
// http://127.0.0.1:<port>/k/<key>/…, and a request without it is refused. The key is made once for a MOGA home and kept
// where only its user can read it, so an address given to an agent works again the next time a serve runs.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import type { RequestListener } from 'node:http';
import path from 'node:path';
import { SERVE_KEY } from '../core/serve-info.ts';
import { home } from '../ops/home.ts';
import { urlOf } from '../ops/local-guard.ts';
import { json } from '../ops/stage-server.ts';
import { writeFileAtomic } from '../ops/write-atomic.ts';

/** The home's key, made the first time. Asked by the process that holds the home's serve, so by one at a time. */
export function serveKey(): string {
  const file = path.join(home(), 'serve', 'key');
  const kept = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
  if (/^[0-9a-f]{32}$/.test(kept)) return kept;
  const key = randomBytes(16).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileAtomic(file, key + '\n', { mode: 0o600 });
  return key;
}

/** What MOGA ships, the same on every computer: the stage's scripts name it from the root of the origin. */
const SHIPPED = /^\/(?:engine\/(?:pkg|library)|node_modules\/(?:@fontsource|three|mediabunny))\/[^%]+$/;

/** Answers with `next` what comes with the key, its path as `next` knows it, and refuses the rest. */
export function keyed(key: string, next: RequestListener): RequestListener {
  const own = Buffer.from(key);
  return (req, res) => {
    const url = req.url || '/';
    const said = SERVE_KEY.exec(url);
    if (said && timingSafeEqual(Buffer.from(said[1]!), own)) {
      const rest = url.slice(said[0].length);
      req.url = rest.startsWith('/') ? rest : '/' + rest;
      return next(req, res);
    }
    // by the path as `next` reads it, its dots resolved
    if (req.method === 'GET' && SHIPPED.test(urlOf(req).pathname)) return next(req, res);
    json(res, 403, {
      ok: false,
      error: `This address needs MOGA's key. Copy it again from MOGA (Settings, or the agent prompt), or run: moga serve --background`,
    });
  };
}
