// MOGA Hub on this computer: the Worker (worker.ts) served by Node over node:sqlite (D1's dialect) and a bucket in
// memory. Tests use it, and so does `pnpm hub:local` to try the online library without Cloudflare.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import worker, { type D1, type Env, type R2 } from './worker.ts';

const MIGRATIONS = path.join(import.meta.dirname, 'migrations');

export function d1(file = ':memory:'): D1 {
  const db = new DatabaseSync(file);
  for (const m of fs.readdirSync(MIGRATIONS).sort()) db.exec(fs.readFileSync(path.join(MIGRATIONS, m), 'utf8'));
  const stmt = (sql: string, args: unknown[] = []): any => ({
    bind: (...v: unknown[]) => stmt(sql, v),
    first: async () => (db.prepare(sql).get(...(args as never[])) as object | undefined) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...(args as never[])) }),
    run: async () => db.prepare(sql).run(...(args as never[])),
  });
  return { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) };
}

export function r2(): R2 & { keys: () => string[] } {
  const m = new Map<string, Uint8Array>();
  return {
    get: async (k) => (m.has(k) ? { arrayBuffer: async () => m.get(k)!.slice().buffer } : null),
    put: async (k, v) => void m.set(k, v),
    keys: () => [...m.keys()],
  };
}

/** Serves the Worker on 127.0.0.1 (port 0 picks a free one); `pending` holds its waitUntil work. */
export async function serve(env: Env, port = 0) {
  const pending: Promise<unknown>[] = [];
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const r = await worker.fetch(
      new Request(`http://${req.headers.host}${req.url}`, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: req.method === 'GET' || req.method === 'HEAD' || !chunks.length ? undefined : Buffer.concat(chunks),
      }),
      env,
      { waitUntil: (p) => void pending.push(p) },
    );
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  return { server, pending, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
}
